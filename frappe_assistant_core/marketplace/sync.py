# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Sync marketplace repos into the catalogue and apply the official block list."""

import dataclasses
import json

import frappe
from frappe import _
from packaging.version import InvalidVersion, Version

from frappe_assistant_core import __version__
from frappe_assistant_core.marketplace import fetch
from frappe_assistant_core.marketplace.fetch import FetchError, normalize_url, parse_url
from frappe_assistant_core.marketplace.manifest import denied_in
from frappe_assistant_core.marketplace.repo_format import (
    BLOCKLIST_FILE,
    ROOT_FILE,
    BlockEntry,
    PackSpec,
    RepoFormatError,
    parse_repo,
)

REPO = "FAC Marketplace Repo"
PACK = "FAC Marketplace Pack"
INSTALLED = "FAC Installed Pack"
PACKS_PREFIX = "packs/"
CATALOGUE_FIELDS = (
    "folder",
    "title",
    "description",
    "version",
    "author",
    "homepage",
    "icon",
    "min_fac_version",
)


def _wanted(path: str) -> bool:
    return path in (ROOT_FILE, BLOCKLIST_FILE) or path.startswith(PACKS_PREFIX)


def _listed_folders(files: dict[str, bytes]) -> list[str]:
    try:
        folders = json.loads(files[ROOT_FILE].decode("utf-8")).get("packs")
    except (KeyError, UnicodeDecodeError, ValueError, AttributeError):
        return []
    return [f for f in folders if isinstance(f, str)] if isinstance(folders, list) else []


def _only_listed_packs(files: dict[str, bytes]) -> dict[str, bytes]:
    """Drop pack files whose folder fac-marketplace.json does not list."""
    listed = {f"{PACKS_PREFIX}{folder}/" for folder in _listed_folders(files)}
    return {
        path: data
        for path, data in files.items()
        if not path.startswith(PACKS_PREFIX) or path.startswith(tuple(listed))
    }


def _incompatibility(min_fac_version: str | None) -> str | None:
    if not min_fac_version:
        return None
    try:
        if Version(str(min_fac_version)) > Version(__version__):
            return _("Needs FAC {0} or newer (this site runs {1}).").format(min_fac_version, __version__)
    except InvalidVersion:
        return _("The pack's min_fac_version ({0}) is not a valid version.").format(min_fac_version)
    return None


def _invalid_reason(pack: PackSpec) -> str | None:
    denied = sorted({name for page in pack.pages for name in denied_in(page.manifest)})
    if denied:
        return _("A page asks for doctypes that no pack may touch: {0}.").format(", ".join(denied))
    return _incompatibility(pack.min_fac_version)


def _metadata(pack: PackSpec) -> dict:
    data = dataclasses.asdict(pack)
    for page in data["pages"]:
        page.pop("preview")
    return data


def _upsert_pack(repo: str, commit: str, pack: PackSpec) -> None:
    name = frappe.db.get_value(PACK, {"repo": repo, "pack_id": pack.id})
    doc = frappe.get_doc(PACK, name) if name else frappe.new_doc(PACK)
    doc.repo = repo
    doc.pack_id = pack.id
    doc.commit = commit
    for fieldname in CATALOGUE_FIELDS:
        doc.set(fieldname, getattr(pack, fieldname))
    doc.requires = pack.requires
    doc.item_counts = {
        "skills": len(pack.skills),
        "prompts": len(pack.prompts),
        "pages": len(pack.pages),
    }
    doc.metadata = _metadata(pack)
    doc.invalid_reason = _invalid_reason(pack)
    doc.save(ignore_permissions=True)


def _refresh_installed(repo: str, pack: PackSpec, commit: str) -> None:
    """Re-derive Update available / Incompatible; a Blocked pack stays blocked."""
    installed = frappe.db.get_value(
        INSTALLED,
        {"repo": repo, "pack_id": pack.id},
        ["name", "status", "installed_commit", "installed_version"],
        as_dict=True,
    )
    if not installed or installed.status == "Blocked":
        return
    if _incompatibility(pack.min_fac_version):
        status = "Incompatible"
    elif commit != installed.installed_commit and pack.version != installed.installed_version:
        status = "Update available"
    else:
        status = "Installed"
    if status != installed.status:
        frappe.db.set_value(INSTALLED, installed.name, "status", status)


def _record_error(repo: str, message: str) -> dict:
    frappe.db.set_value(REPO, repo, {"sync_status": "Error", "sync_error": message})
    return {"status": "Error", "error": message}


def sync_repo(repo: str) -> dict:
    doc = frappe.get_doc(REPO, repo)
    try:
        addr = parse_url(doc.url)
        resolved = fetch.resolve_ref(addr, doc.ref or None)
        files = fetch.fetch_files(addr, resolved.commit, _wanted)
        contents = parse_repo(_only_listed_packs(files))
    except (FetchError, RepoFormatError) as exc:
        return _record_error(repo, str(exc))

    listed = {pack.id for pack in contents.packs}
    stale = frappe.get_all(
        PACK, filters={"repo": repo, "pack_id": ("not in", list(listed) or [""])}, pluck="name"
    )
    for name in stale:
        frappe.delete_doc(PACK, name, ignore_permissions=True, force=True)
    for pack in contents.packs:
        _upsert_pack(repo, resolved.commit, pack)
        _refresh_installed(repo, pack, resolved.commit)

    frappe.db.set_value(
        REPO,
        repo,
        {
            "sync_status": "Synced",
            "sync_error": None,
            "last_synced_on": frappe.utils.now_datetime(),
            "last_commit": resolved.commit,
            "followed_ref": resolved.ref_name,
            "title": doc.title or contents.name or None,
        },
    )
    if doc.is_official:
        apply_blocklist(contents.blocklist)
    return {"status": "Synced", "packs": len(contents.packs), "notices": contents.notices}


def _item_hashes(installed_pack: str) -> set[str]:
    hashes = set()
    for item in frappe.get_all(
        "FAC Installed Pack Item", filters={"parent": installed_pack}, fields=["item_doctype", "item_name"]
    ):
        value = frappe.db.get_value(item.item_doctype, item.item_name, "content_hash")
        if value:
            hashes.add(value)
    return hashes


def _matches(entry: BlockEntry, commit: str | None, hashes: set[str]) -> bool:
    if not entry.commit and not entry.content_hash:
        return True
    return bool(
        (entry.commit and entry.commit == commit) or (entry.content_hash and entry.content_hash in hashes)
    )


def apply_blocklist(entries: list[BlockEntry]) -> int:
    """Mark catalogue rows and installed packs the entries name; return how many rows changed."""
    repos_by_url: dict[str, list[str]] = {}
    for row in frappe.get_all(REPO, fields=["name", "url"]):
        repos_by_url.setdefault(normalize_url(row.url), []).append(row.name)

    changed = 0
    for entry in entries:
        for repo in repos_by_url.get(normalize_url(entry.repo_url), []):
            installed = frappe.db.get_value(
                INSTALLED,
                {"repo": repo, "pack_id": entry.pack_id},
                ["name", "installed_commit"],
                as_dict=True,
            )
            hashes = _item_hashes(installed.name) if installed else set()
            reason = entry.reason or _("Blocked by the marketplace.")
            if installed and _matches(entry, installed.installed_commit, hashes):
                frappe.db.set_value(INSTALLED, installed.name, "status", "Blocked")
                changed += 1
            catalogue = frappe.db.get_value(
                PACK, {"repo": repo, "pack_id": entry.pack_id}, ["name", "commit"], as_dict=True
            )
            if catalogue and _matches(entry, catalogue.commit, hashes):
                frappe.db.set_value(PACK, catalogue.name, {"blocked": 1, "block_reason": reason})
                changed += 1
    return changed


def sync_all() -> None:
    """Scheduler job: official repo first, one commit per repo so a failure keeps earlier work."""
    for repo in frappe.get_all(REPO, order_by="is_official desc, creation asc", pluck="name"):
        sync_repo(repo)
        # A scheduler job has no request to commit for it, and one repo's failure must not undo another's.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
