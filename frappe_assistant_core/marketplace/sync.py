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
from frappe_assistant_core.marketplace.fetch import FetchError, canonical_url, parse_url
from frappe_assistant_core.marketplace.flags import installing
from frappe_assistant_core.marketplace.hashing import content_hash
from frappe_assistant_core.marketplace.manifest import denied_in
from frappe_assistant_core.marketplace.repo_format import (
    BLOCKLIST_FILE,
    ROOT_FILE,
    BlockEntry,
    PackSpec,
    RepoFormatError,
    parse_repo,
)

SAVEPOINT = "marketplace_sync_repo"
SUSPEND_SAVEPOINT = "marketplace_suspend_item"
REPO = "FAC Marketplace Repo"
PACK = "FAC Marketplace Pack"
INSTALLED = "FAC Installed Pack"
INSTALLED_ITEM = "FAC Installed Pack Item"
# The status a blocked pack's skills and prompts are moved to; every path that serves them to
# FACO or an MCP client (api/handlers/resources.py, prompts.py, mcp/skills.py) needs Published.
SUSPENDED_STATUS = {"FAC Skill": "Deprecated", "Prompt Template": "Archived"}
PACKS_PREFIX = "packs/"
CATALOGUE_FIELDS = (
    "folder",
    "title",
    "description",
    "version",
    "author",
    "homepage",
    "icon",
    "category",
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


def _unreadable_version(version: str) -> str | None:
    try:
        Version(version)
    except InvalidVersion:
        return _("The pack's version ({0}) is not a valid version.").format(version)
    return None


def is_newer(version: str | None, installed: str | None) -> bool:
    """Whether `version` is later than `installed`; one that cannot be read is not."""
    try:
        return Version(str(version)) > Version(str(installed))
    except InvalidVersion:
        return False


def _invalid_reason(pack: PackSpec) -> str | None:
    if pack.problems:
        return "; ".join(pack.problems)
    denied = sorted({name for page in pack.pages for name in denied_in(page.manifest)})
    if denied:
        return _("A page asks for doctypes that no pack may touch: {0}.").format(", ".join(denied))
    return _unreadable_version(pack.version) or _incompatibility(pack.min_fac_version)


def _metadata(pack: PackSpec) -> dict:
    return dataclasses.asdict(pack)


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


def _installed_status(
    installed_commit: str | None,
    installed_version: str | None,
    commit: str | None,
    version: str | None,
    min_fac_version: str | None,
) -> str:
    if _incompatibility(min_fac_version):
        return "Incompatible"
    # Only forward: a tag can point back at older content, and going back is what rollback is for.
    if commit != installed_commit and is_newer(version, installed_version):
        return "Update available"
    return "Installed"


def _refresh_installed(repo: str, pack: PackSpec, commit: str) -> None:
    """Re-derive Update available / Incompatible; a Blocked pack is left to the block list."""
    installed = frappe.db.get_value(
        INSTALLED,
        {"repo": repo, "pack_id": pack.id},
        ["name", "status", "installed_commit", "installed_version"],
        as_dict=True,
    )
    if not installed or installed.status == "Blocked":
        return
    status = _installed_status(
        installed.installed_commit, installed.installed_version, commit, pack.version, pack.min_fac_version
    )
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

    notices = list(contents.notices)
    if doc.is_official:
        notices += _store_blocklist(repo, contents.blocklist)
    frappe.db.set_value(
        REPO,
        repo,
        {
            "sync_status": "Synced",
            "sync_error": None,
            # Kept so the repo's author sees them on the Marketplace, not just in this call's reply.
            "sync_notices": json.dumps(notices),
            "last_synced_on": frappe.utils.now_datetime(),
            "last_commit": resolved.commit,
            "followed_ref": resolved.ref_name,
            "title": doc.title or contents.name or None,
        },
    )
    apply_stored_blocklist(None if doc.is_official else repo)
    return {"status": "Synced", "packs": len(contents.packs), "notices": notices}


def _store_blocklist(official: str, entries: list[BlockEntry]) -> list[str]:
    """Keep the official repo's entries so every later sync can apply them; return notices."""
    notices = []
    kept = []
    for entry in entries:
        try:
            canonical_url(entry.repo_url)
        except FetchError:
            notices.append(
                _("Ignored a block list entry with an unsupported URL: {0}").format(entry.repo_url)
            )
            continue
        kept.append(dataclasses.asdict(entry))
    frappe.db.set_value(REPO, official, "blocklist", json.dumps(kept))
    return notices


def _stored_blocklist() -> dict[tuple[str, str], list[BlockEntry]]:
    raw = frappe.db.get_value(REPO, {"is_official": 1}, "blocklist")
    index: dict[tuple[str, str], list[BlockEntry]] = {}
    for item in frappe.parse_json(raw) if raw else []:
        entry = BlockEntry(**item)
        index.setdefault((canonical_url(entry.repo_url), entry.pack_id), []).append(entry)
    return index


def _item_hashes(installed_pack: str) -> set[str]:
    hashes = set()
    for item in frappe.get_all(
        "FAC Installed Pack Item", filters={"parent": installed_pack}, fields=["item_doctype", "item_name"]
    ):
        value = frappe.db.get_value(item.item_doctype, item.item_name, "content_hash")
        if value:
            hashes.add(value)
    return hashes


def _catalogue_hashes(metadata: dict) -> set[str]:
    """Content hashes of the items a catalogue row would install."""
    hashes = {content_hash("FAC Skill", skill["fields"]) for skill in metadata.get("skills", [])}
    hashes |= {content_hash("Prompt Template", prompt["fields"]) for prompt in metadata.get("prompts", [])}
    hashes |= {content_hash("FAC Page", page) for page in metadata.get("pages", [])}
    return hashes


def _first_match(entries: list[BlockEntry], commit: str | None, hashes: set[str]) -> BlockEntry | None:
    for entry in entries:
        if not entry.commit and not entry.content_hash:
            return entry
        if (entry.commit and entry.commit == commit) or (entry.content_hash in hashes):
            return entry
    return None


def matching_block_entry(repo: str, pack_id: str, commit: str | None, metadata: dict) -> BlockEntry | None:
    """The stored block list entry that would block installing `metadata` at `commit`, if any."""
    try:
        url = canonical_url(frappe.db.get_value(REPO, repo, "url"))
    except FetchError:
        return None
    return _first_match(_stored_blocklist().get((url, pack_id), []), commit, _catalogue_hashes(metadata))


def apply_stored_blocklist(repo: str | None = None) -> None:
    """Recompute blocked state of `repo`'s catalogue rows and installed packs (all repos if None).

    Reads the entries stored at the last official sync, so a removed or re-pinned entry unblocks.
    """
    index = _stored_blocklist()
    filters = {"name": repo} if repo else {}
    for row in frappe.get_all(REPO, filters=filters, fields=["name", "url"]):
        try:
            url = canonical_url(row.url)
        except FetchError:
            continue
        _recompute_catalogue(row.name, url, index)
        _recompute_installed(row.name, url, index)


def _recompute_catalogue(repo: str, url: str, index: dict) -> None:
    for pack in frappe.get_all(
        PACK,
        filters={"repo": repo},
        fields=["name", "pack_id", "commit", "metadata", "blocked", "block_reason"],
    ):
        # Only this row's own content counts: an entry aimed at an installed older version must
        # not block the update that replaces it.
        hashes = _catalogue_hashes(frappe.parse_json(pack.metadata) if pack.metadata else {})
        entry = _first_match(index.get((url, pack.pack_id), []), pack.commit, hashes)
        blocked = 1 if entry else 0
        reason = (entry.reason or _("Blocked by the marketplace.")) if entry else None
        if (pack.blocked or 0, pack.block_reason or None) != (blocked, reason):
            frappe.db.set_value(PACK, pack.name, {"blocked": blocked, "block_reason": reason})


def _recompute_installed(repo: str, url: str, index: dict) -> None:
    for installed in frappe.get_all(
        INSTALLED,
        filters={"repo": repo},
        fields=["name", "pack_id", "status", "installed_commit", "installed_version"],
    ):
        entry = _first_match(
            index.get((url, installed.pack_id), []), installed.installed_commit, _item_hashes(installed.name)
        )
        status = "Blocked" if entry else _unblocked_status(repo, installed)
        if status and status != installed.status:
            frappe.db.set_value(INSTALLED, installed.name, "status", status)
        # After the status: a suspension that fails must not take the block down with it.
        suspend_items(installed.name, blocked=bool(entry))


def _unblocked_status(repo: str, installed) -> str | None:
    """The status a pack that is no longer blocked returns to; None when it was not blocked."""
    if installed.status != "Blocked":
        return None
    catalogue = frappe.db.get_value(
        PACK,
        {"repo": repo, "pack_id": installed.pack_id},
        ["commit", "version", "min_fac_version"],
        as_dict=True,
    )
    if not catalogue:
        return "Installed"
    return _installed_status(
        installed.installed_commit,
        installed.installed_version,
        catalogue.commit,
        catalogue.version,
        catalogue.min_fac_version,
    )


def _set_status(doctype: str, name: str, status: str) -> None:
    """Move one skill or prompt to ``status``; one record's failure never stops the others.

    Saved as a document so the record's own cache clearing runs (the lock allows the installer).
    A record that will not save, such as a legacy one today's validation refuses, gets the status
    written directly. Status is not a content field, so the content hash still holds.
    """
    frappe.db.savepoint(SUSPEND_SAVEPOINT)
    try:
        doc = frappe.get_doc(doctype, name)
        doc.status = status
        with installing():
            doc.save(ignore_permissions=True)
    except Exception:
        frappe.db.rollback(save_point=SUSPEND_SAVEPOINT)
        frappe.log_error(title=f"Marketplace: could not save {doctype} {name}; status set directly")
        frappe.db.set_value(doctype, name, "status", status)
        frappe.clear_document_cache(doctype, name)
        _clear_item_cache(doctype, name)


def _clear_item_cache(doctype: str, name: str) -> None:
    """The cache clearing the record's own save would have run (FAC Skill / Prompt Template)."""
    doc = frappe.get_doc(doctype, name)
    clear = getattr(doc, "clear_skill_cache", None) or doc.clear_prompt_cache
    clear()


def suspend_items(installed: str, blocked: bool) -> None:
    """Take a blocked pack's skills and prompts out of service, or put them back once unblocked.

    Each item row keeps the status its record had, so unblocking restores what the admin had set.
    A record deleted on the site or no longer linked to the pack is left alone.
    """
    rows = frappe.get_all(
        INSTALLED_ITEM,
        filters={
            "parent": installed,
            "parenttype": INSTALLED,
            "item_doctype": ("in", list(SUSPENDED_STATUS)),
        },
        fields=["name", "item_doctype", "item_name", "suspended_status"],
    )
    for row in rows:
        if not blocked and not row.suspended_status:
            continue
        record = frappe.db.get_value(
            row.item_doctype, row.item_name, ["status", "marketplace_pack"], as_dict=True
        )
        if not record or record.marketplace_pack != installed:
            continue
        held = SUSPENDED_STATUS[row.item_doctype]
        if blocked and record.status != held:
            if not row.suspended_status:
                frappe.db.set_value(INSTALLED_ITEM, row.name, "suspended_status", record.status)
            _set_status(row.item_doctype, row.item_name, held)
        elif not blocked:
            if record.status == held:
                _set_status(row.item_doctype, row.item_name, row.suspended_status)
            frappe.db.set_value(INSTALLED_ITEM, row.name, "suspended_status", None)


def sync_all() -> None:
    """Scheduler job: official repo first; one repo's failure must not stop the others."""
    for repo in frappe.get_all(REPO, order_by="is_official desc, creation asc", pluck="name"):
        frappe.db.savepoint(SAVEPOINT)
        try:
            sync_repo(repo)
        except Exception:
            frappe.db.rollback(save_point=SAVEPOINT)
            frappe.log_error(title=f"Marketplace sync failed: {repo}")
            _record_error(repo, _("Sync failed unexpectedly. See the Error Log."))
        # A scheduler job has no request to commit for it, and each repo's work is kept on its own.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit

    # Imported here: install builds on this module.
    from frappe_assistant_core.marketplace import install

    install.auto_update_all()
