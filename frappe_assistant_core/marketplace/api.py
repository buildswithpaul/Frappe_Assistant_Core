# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""System Manager endpoints for managing marketplace repos and browsing their catalogue."""

import frappe
from frappe import _

from frappe_assistant_core.marketplace import install, skipped
from frappe_assistant_core.marketplace.fetch import FetchError, canonical_url, parse_url
from frappe_assistant_core.marketplace.hashing import ARGUMENT_KEYS, CONTENT_FIELDS
from frappe_assistant_core.marketplace.sync import INSTALLED, PACK, REPO, sync_repo

REPO_FIELDS = [
    "name",
    "url",
    "title",
    "is_official",
    "auto_update",
    "ref",
    "sync_status",
    "last_synced_on",
    "last_commit",
    "followed_ref",
    "sync_error",
    "sync_notices",
]
PACK_FIELDS = [
    "name",
    "repo",
    "pack_id",
    "folder",
    "title",
    "description",
    "version",
    "author",
    "homepage",
    "icon",
    "category",
    "commit",
    "min_fac_version",
    "requires",
    "item_counts",
    "blocked",
    "block_reason",
    "invalid_reason",
]


def _admin_only() -> None:
    # Not frappe.only_for: on v15 it returns early under test, so a test could not prove the check.
    if "System Manager" not in frappe.get_roles():
        frappe.throw(_("Only a System Manager can manage the marketplace."), frappe.PermissionError)


def _safe_canonical(url: str) -> str | None:
    try:
        return canonical_url(url)
    except FetchError:
        return None


@frappe.whitelist(methods=["GET"])
def list_repos() -> list[dict]:
    _admin_only()
    repos = frappe.get_all(REPO, fields=REPO_FIELDS, order_by="is_official desc, creation asc")
    for repo in repos:
        repo["pack_count"] = frappe.db.count(PACK, {"repo": repo.name})
        repo["sync_notices"] = frappe.parse_json(repo.sync_notices) if repo.sync_notices else []
    return repos


@frappe.whitelist(methods=["POST"])
def add_repo(url: str, ref: str | None = None) -> dict:
    _admin_only()
    try:
        addr = parse_url(url)
    except FetchError as exc:
        frappe.throw(str(exc))
    normalised = canonical_url(url)
    if normalised in {_safe_canonical(existing) for existing in frappe.get_all(REPO, pluck="url")}:
        frappe.throw(_("This repository is already added."))
    repo = frappe.get_doc(
        {
            "doctype": REPO,
            "url": normalised,
            "title": f"{addr.owner}/{addr.name}",
            "ref": (ref or "").strip() or None,
            "auto_update": 0,
        }
    ).insert(ignore_permissions=True)
    return {"repo": repo.name, **sync_repo(repo.name)}


@frappe.whitelist(methods=["POST"])
def remove_repo(repo: str) -> None:
    _admin_only()
    if frappe.db.get_value(REPO, repo, "is_official"):
        frappe.throw(_("The official repository cannot be removed."))
    installed = frappe.get_all(INSTALLED, filters={"repo": repo}, pluck="title")
    if installed:
        frappe.throw(
            _("Uninstall these packs first: {0}.").format(", ".join(name or "?" for name in installed))
        )
    for name in frappe.get_all(PACK, filters={"repo": repo}, pluck="name"):
        frappe.delete_doc(PACK, name, ignore_permissions=True, force=True)
    frappe.delete_doc(REPO, repo, ignore_permissions=True)


@frappe.whitelist(methods=["POST"])
def set_auto_update(repo: str, enabled: bool) -> None:
    _admin_only()
    frappe.db.set_value(REPO, repo, "auto_update", int(enabled))


@frappe.whitelist(methods=["POST"])
def sync_now(repo: str) -> dict:
    _admin_only()
    return sync_repo(repo)


@frappe.whitelist(methods=["GET"])
def list_packs(repo: str | None = None) -> list[dict]:
    _admin_only()
    packs = frappe.get_all(
        PACK,
        filters={"repo": repo} if repo else {},
        fields=[*PACK_FIELDS, "metadata"],
        order_by="title asc",
    )
    repo_urls = dict(frappe.get_all(REPO, fields=["name", "url"], as_list=True))
    result = []
    for pack in packs:
        pack["requires"] = frappe.parse_json(pack.requires) if pack.requires else {}
        pack["item_counts"] = frappe.parse_json(pack.item_counts) if pack.item_counts else {}
        metadata = frappe.parse_json(pack.pop("metadata") or "{}")
        pack["preview_url"] = install.first_preview_url(repo_urls.get(pack.repo), pack.commit, metadata)
        installed = frappe.db.get_value(
            INSTALLED,
            {"repo": pack.repo, "pack_id": pack.pack_id},
            ["name", "status", "installed_version", "previous_commit"],
            as_dict=True,
        )
        pack["installed"] = installed.name if installed else None
        pack["installed_status"] = installed.status if installed else None
        pack["installed_version"] = installed.installed_version if installed else None
        pack["can_roll_back"] = bool(installed and installed.previous_commit)
        result.append(pack)
    return result


@frappe.whitelist(methods=["GET"])
def installed_pack(installed: str) -> dict:
    _admin_only()
    return install.installed_contents(installed)


@frappe.whitelist(methods=["GET"])
def skipped_ar_packs() -> list[dict]:
    """Packs from FAC Cloud the upgrade could not install yet, with the catalogue row to open."""
    _admin_only()
    official = frappe.db.get_value(REPO, {"is_official": 1})
    notices = []
    for entry in skipped.skipped():
        if official and frappe.db.exists(INSTALLED, {"repo": official, "pack_id": entry.get("pack_id")}):
            continue
        pack = official and frappe.db.get_value(PACK, {"repo": official, "pack_id": entry.get("pack_id")})
        notices.append(
            {
                "pack_id": entry.get("pack_id"),
                "title": entry.get("title") or entry.get("pack_id"),
                "missing": entry.get("missing") or [],
                "pack": pack or None,
            }
        )
    return notices


@frappe.whitelist(methods=["POST"])
def preview_install(pack: str) -> dict:
    _admin_only()
    return install.preview_install(pack)


@frappe.whitelist(methods=["POST"])
def install_pack(pack: str, expected_commit: str, page_roles: dict | None = None) -> dict:
    _admin_only()
    return install.install_pack(pack, page_roles or {}, expected_commit)


@frappe.whitelist(methods=["POST"])
def preview_update(installed: str) -> dict:
    _admin_only()
    return install.preview_update(installed)


@frappe.whitelist(methods=["POST"])
def preview_rollback(installed: str) -> dict:
    _admin_only()
    return install.preview_rollback(installed)


@frappe.whitelist(methods=["POST"])
def update_pack(installed: str, confirmed_commit: str | None = None) -> dict:
    _admin_only()
    return install.update_pack(installed, confirmed_commit=confirmed_commit)


@frappe.whitelist(methods=["POST"])
def rollback_pack(installed: str, confirmed_commit: str | None = None) -> dict:
    _admin_only()
    return install.rollback_pack(installed, confirmed_commit=confirmed_commit)


@frappe.whitelist(methods=["POST"])
def uninstall_pack(installed: str) -> list[str]:
    _admin_only()
    return install.uninstall_pack(installed)


COPY_ID_FIELD = {"FAC Skill": "skill_id", "Prompt Template": "prompt_id", "FAC Page": "slug"}


def _free_copy_id(doctype: str, base: str) -> str:
    fieldname = COPY_ID_FIELD[doctype]
    candidate, n = f"{base}-copy", 1
    while frappe.db.exists(doctype, {fieldname: candidate}):
        n += 1
        candidate = f"{base}-copy-{n}"
    return candidate


@frappe.whitelist(methods=["POST"])
def make_local_copy(doctype: str, name: str) -> str:
    """Copy a marketplace record's content into a new, editable record of the caller's own."""
    if doctype not in COPY_ID_FIELD:
        frappe.throw(_("{0} cannot be copied from the marketplace.").format(doctype))
    is_page = doctype == "FAC Page"
    # A page copy carries the source's script, so the caller must be allowed to change the source.
    frappe.has_permission(doctype, "write" if is_page else "read", doc=name, throw=True)
    source = frappe.get_doc(doctype, name)
    values = {field: source.get(field) for field in CONTENT_FIELDS[doctype]}
    if is_page:
        values["manifest"] = frappe.parse_json(values["manifest"]) if values["manifest"] else None
        values.update(
            title=source.title,
            description=source.description,
            slug=_free_copy_id(doctype, source.slug),
            origin="Local",
            visibility="Only me",
            published=0,
        )
    else:
        values["arguments"] = [
            {key: row.get(key) for key in ARGUMENT_KEYS} for row in source.get("arguments") or []
        ]
        id_field = COPY_ID_FIELD[doctype]
        values.update(
            {
                id_field: _free_copy_id(doctype, source.get(id_field)),
                "visibility": "Private",
                "status": "Draft",
            }
        )
    copy = frappe.get_doc({"doctype": doctype, **values})
    copy.insert()
    return copy.name
