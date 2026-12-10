# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Install the packs a FAC Cloud tenant had enabled in AR from the official marketplace repo.

AR's own pack system is retired. The upgrade patch marks a site `pending`; `migrate` then
settles it as `done` (or `not_applicable` without FAC Cloud). While AR or the official repo
is unreachable the site stays `pending`, and the hourly job, `initialize_spa` and
`send_message` keep trying, at most once per `RETRY_SECONDS`.
"""

from collections.abc import Iterator
from contextlib import contextmanager

import frappe

from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client
from frappe_assistant_core.marketplace import skipped
from frappe_assistant_core.marketplace.install import install_pack, install_refusal_lines, preview_install
from frappe_assistant_core.marketplace.seed import ensure_official_repo
from frappe_assistant_core.marketplace.sync import sync_repo

MIGRATION_KEY = "fac_marketplace_ar_migration"
THROTTLE_KEY = "fac_marketplace_ar_migration_last_try"
LOCK_KEY = "fac_marketplace_ar_migration_lock"
LOCK_SECONDS = 1800
PENDING = "pending"
DONE = "done"
NOT_APPLICABLE = "not_applicable"
RETRY_SECONDS = 600
PACK = "FAC Marketplace Pack"
INSTALLED = "FAC Installed Pack"
SAVEPOINT = "marketplace_ar_migration_pack"
SKIPPED_KEY = skipped.SKIPPED_KEY


def _acquire(key: str, seconds: int) -> bool:
    """Take `key` for `seconds` unless someone holds it; one atomic Redis SET NX, shared by all workers."""
    # make_key adds the site prefix; set_value has no NX, which is why the raw set is used.
    site_key = frappe.cache.make_key(key)
    taken = frappe.cache.set(site_key, 1, nx=True, ex=seconds)  # nosemgrep: frappe-cache-breaks-multitenancy
    return bool(taken)


def state() -> str | None:
    return frappe.db.get_default(MIGRATION_KEY)


def mark(value: str) -> str:
    frappe.db.set_default(MIGRATION_KEY, value)
    return value


@contextmanager
def _as_administrator() -> Iterator[None]:
    """Installed packs are owned by, and recorded as installed by, the site's administrator."""
    previous = frappe.session.user
    frappe.set_user("Administrator")  # nosemgrep: frappe-setuser
    try:
        yield
    finally:
        frappe.set_user(previous)  # nosemgrep: frappe-setuser


def _enabled_pack_ids(client) -> set[str] | None:
    """The packs the tenant had on in AR, or None when AR cannot say."""
    try:
        response = client.list_packs()
    except Exception:
        frappe.log_error(title="Marketplace migration: AR packs unavailable")
        return None
    if response is None:
        return None
    return {pack["pack_id"] for pack in response.get("packs") or [] if pack.get("enabled")}


def _install(repo: str, pack_id: str) -> dict | bool:
    """Install one pack. Return a skipped entry when the installer refuses it for a reason a retry
    cannot clear, False when the install failed and should be tried again, and True otherwise."""
    pack = frappe.db.get_value(PACK, {"repo": repo, "pack_id": pack_id})
    if not pack or frappe.db.exists(INSTALLED, {"repo": repo, "pack_id": pack_id}):
        return True
    preview = preview_install(pack)
    refusal = install_refusal_lines(pack)
    if refusal:
        return {"pack_id": pack_id, "title": preview["title"], "missing": refusal}
    page_roles = {page["slug"]: page["suggested_roles_here"] for page in preview["pages"]}
    frappe.db.savepoint(SAVEPOINT)
    try:
        install_pack(pack, page_roles, preview["commit"])
    except Exception:
        frappe.db.rollback(save_point=SAVEPOINT)
        frappe.log_error(title=f"Marketplace migration: could not install {pack_id}")
        return False
    return True


def migrate() -> str:
    """Install the tenant's enabled AR packs that the official repo also offers; return the state.

    Packs the installer refuses (blocked, invalid, a denied doctype, a missing requirement) are
    recorded for the Marketplace's notice. A pack whose install raised anyway keeps the site
    pending, so a later run tries it again.
    """
    client = get_fac_cloud_client()
    if client is None:
        return mark(NOT_APPLICABLE)
    enabled = _enabled_pack_ids(client)
    if enabled is None:
        return mark(PENDING)
    if not enabled:
        return mark(DONE)
    official = ensure_official_repo()
    if sync_repo(official)["status"] != "Synced":
        return mark(PENDING)
    with _as_administrator():
        outcomes = [_install(official, pack_id) for pack_id in sorted(enabled)]
    skipped.record([outcome for outcome in outcomes if isinstance(outcome, dict)])
    return mark(DONE if False not in outcomes else PENDING)


def run_pending() -> None:
    """Scheduler and background-job entry; a background job commits its own work.

    One run at a time: the hourly job and a queued retry can overlap, and two runs that both
    see `pending` would install a pack twice (FAC Installed Pack has no unique key).
    """
    if not _acquire(LOCK_KEY, LOCK_SECONDS):
        return
    try:
        if state() == PENDING:
            migrate()
            # A background job owns its transaction; nothing else commits it.
            frappe.db.commit()  # nosemgrep: frappe-manual-commit
    finally:
        frappe.cache.delete_value(LOCK_KEY)


def run_pending_if_due() -> None:
    """Queue `run_pending` while the site is pending, at most once per RETRY_SECONDS.

    A settled site costs one cached default read.
    """
    if state() != PENDING or not _acquire(THROTTLE_KEY, RETRY_SECONDS):
        return
    frappe.enqueue(
        f"{__name__}.run_pending",
        queue="long",
        job_id=MIGRATION_KEY,
        deduplicate=True,
        enqueue_after_commit=True,
    )


def nudge() -> None:
    """`run_pending_if_due` for request paths: it must never raise into the request."""
    try:
        run_pending_if_due()
    except Exception:
        frappe.log_error(title="Marketplace migration: could not queue the retry")
