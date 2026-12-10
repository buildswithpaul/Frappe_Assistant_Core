# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Install the packs a FAC Cloud tenant had enabled in AR from the official marketplace repo.

AR's own pack system is retired. The upgrade patch marks a site `pending`; `migrate` then
settles it as `done` (or `not_applicable` without FAC Cloud). While AR or the official repo
is unreachable the site stays `pending`, and the hourly job, `initialize_spa` and
`send_message` keep trying, at most once per `RETRY_SECONDS`.
"""

import time
from collections.abc import Iterator
from contextlib import contextmanager

import frappe

from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client
from frappe_assistant_core.marketplace.install import install_pack, preview_install
from frappe_assistant_core.marketplace.seed import ensure_official_repo
from frappe_assistant_core.marketplace.sync import sync_repo

MIGRATION_KEY = "fac_marketplace_ar_migration"
THROTTLE_KEY = "fac_marketplace_ar_migration_last_try"
PENDING = "pending"
DONE = "done"
NOT_APPLICABLE = "not_applicable"
RETRY_SECONDS = 600
PACK = "FAC Marketplace Pack"
INSTALLED = "FAC Installed Pack"
SAVEPOINT = "marketplace_ar_migration_pack"


def state() -> str | None:
    return frappe.db.get_default(MIGRATION_KEY)


def mark(value: str) -> str:
    frappe.db.set_default(MIGRATION_KEY, value)
    return value


@contextmanager
def _as_administrator() -> Iterator[None]:
    """Installed packs are owned by, and recorded as installed by, the site's administrator."""
    previous = frappe.session.user
    frappe.set_user("Administrator")  # nosemgrep
    try:
        yield
    finally:
        frappe.set_user(previous)  # nosemgrep


def _enabled_pack_ids() -> set[str] | None:
    """The packs the tenant had on in AR, or None when AR cannot say."""
    client = get_fac_cloud_client()
    try:
        response = client.list_packs()
    except Exception:
        frappe.log_error(title="Marketplace migration: AR packs unavailable")
        return None
    if response is None:
        return None
    return {pack["pack_id"] for pack in response.get("packs") or [] if pack.get("enabled")}


def _install(repo: str, pack_id: str) -> None:
    pack = frappe.db.get_value(PACK, {"repo": repo, "pack_id": pack_id})
    if not pack or frappe.db.exists(INSTALLED, {"repo": repo, "pack_id": pack_id}):
        return
    preview = preview_install(pack)
    if preview["missing"]:
        frappe.logger("fac_marketplace").info(
            "AR pack %s not installed, this site lacks: %s", pack_id, ", ".join(preview["missing"])
        )
        return
    page_roles = {page["slug"]: page["suggested_roles_here"] for page in preview["pages"]}
    frappe.db.savepoint(SAVEPOINT)
    try:
        install_pack(pack, page_roles, preview["commit"])
    except Exception:
        frappe.db.rollback(save_point=SAVEPOINT)
        frappe.log_error(title=f"Marketplace migration: could not install {pack_id}")


def migrate() -> str:
    """Install the tenant's enabled AR packs that the official repo also offers; return the state."""
    if get_fac_cloud_client() is None:
        return mark(NOT_APPLICABLE)
    enabled = _enabled_pack_ids()
    if enabled is None:
        return mark(PENDING)
    if enabled:
        official = ensure_official_repo()
        if sync_repo(official)["status"] != "Synced":
            return mark(PENDING)
        with _as_administrator():
            for pack_id in sorted(enabled):
                _install(official, pack_id)
    return mark(DONE)


def run_pending() -> None:
    """Scheduler and background-job entry; a background job commits its own work."""
    if state() == PENDING:
        migrate()
        # A background job owns its transaction; nothing else commits it.
        frappe.db.commit()  # nosemgrep


def run_pending_if_due() -> None:
    """Queue `run_pending` while the site is pending, at most once per RETRY_SECONDS.

    A settled site costs one cached default read.
    """
    if state() != PENDING:
        return
    now = time.time()
    last = frappe.cache.get_value(THROTTLE_KEY)
    if last and now - last < RETRY_SECONDS:
        return
    frappe.cache.set_value(THROTTLE_KEY, now)
    frappe.enqueue(f"{__name__}.run_pending", queue="long", enqueue_after_commit=True)


def nudge() -> None:
    """`run_pending_if_due` for request paths: it must never raise into the request."""
    try:
        run_pending_if_due()
    except Exception:
        frappe.log_error(title="Marketplace migration: could not queue the retry")
