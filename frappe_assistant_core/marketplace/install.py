# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Install, update, roll back and uninstall marketplace packs.

Content comes from the catalogue row's stored metadata, so none of this touches the network:
rollback installs from the metadata kept at the previous update.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

import frappe
from frappe import _
from frappe.utils import cint

from frappe_assistant_core.marketplace import sync
from frappe_assistant_core.marketplace.fetch import parse_url
from frappe_assistant_core.marketplace.hashing import ARGUMENT_KEYS, CONTENT_FIELDS, content_hash
from frappe_assistant_core.marketplace.manifest import describe, widens
from frappe_assistant_core.marketplace.sync import INSTALLED, PACK, REPO

# Read by the content lock on FAC Page / FAC Skill / Prompt Template.
INSTALLING_FLAG = "fac_marketplace_installing"
PAGE = "FAC Page"
SKILL = "FAC Skill"
PROMPT = "Prompt Template"
KIND = {SKILL: "skills", PROMPT: "prompts", PAGE: "pages"}
ID_FIELD = {SKILL: "skill_id", PROMPT: "prompt_id"}
WIDENS = "manifest widens"
SAVEPOINT = "marketplace_auto_update"


@dataclass
class Item:
    doctype: str
    key: str
    title: str
    # The values the record's content fields are set from.
    spec: dict

    @property
    def hash(self) -> str:
        return content_hash(self.doctype, self.spec)


def _items(metadata: dict) -> list[Item]:
    items = [
        Item(SKILL, s["skill_id"], s["fields"].get("title") or s["skill_id"], s["fields"])
        for s in metadata.get("skills") or []
    ]
    items += [
        Item(PROMPT, p["prompt_id"], p["fields"].get("title") or p["prompt_id"], p["fields"])
        for p in metadata.get("prompts") or []
    ]
    items += [Item(PAGE, page["slug"], page["title"], page) for page in metadata.get("pages") or []]
    return items


def _json(value) -> dict:
    return frappe.parse_json(value) if value else {}


@contextmanager
def _installing() -> Iterator[None]:
    previous = frappe.flags.get(INSTALLING_FLAG)
    frappe.flags[INSTALLING_FLAG] = True
    try:
        yield
    finally:
        frappe.flags[INSTALLING_FLAG] = previous


# --- requirements and refusals ---------------------------------------------------------


def _names(requires: dict, key: str) -> list[str]:
    value = requires.get(key) if isinstance(requires, dict) else None
    return [name for name in value if isinstance(name, str)] if isinstance(value, list) else []


def _has_field(spec: str) -> bool:
    doctype, _sep, fieldname = spec.partition(".")
    return (
        bool(fieldname)
        and bool(frappe.db.exists("DocType", doctype))
        and frappe.get_meta(doctype).has_field(fieldname)
    )


def missing_requirements(metadata: dict) -> list[str]:
    """Plain sentences for what the pack or its pages need that this site lacks."""
    sources = [metadata.get("requires") or {}]
    sources += [(page.get("manifest") or {}).get("requires") or {} for page in metadata.get("pages") or []]
    apps = set(frappe.get_installed_apps())
    missing: list[str] = []

    def add(line: str) -> None:
        if line not in missing:
            missing.append(line)

    for requires in sources:
        for app in _names(requires, "apps"):
            if app not in apps:
                add(_("Needs the {0} app, which is not installed.").format(app))
        for doctype in _names(requires, "doctypes"):
            if not frappe.db.exists("DocType", doctype):
                add(_("Needs the {0} doctype, which this site does not have.").format(doctype))
        for report in _names(requires, "reports"):
            if not frappe.db.exists("Report", report):
                add(_("Needs the {0} report, which this site does not have.").format(report))
        for spec in _names(requires, "custom_fields"):
            if not _has_field(spec):
                add(_("Needs the field {0}, which this site does not have.").format(spec))
    for skill in metadata.get("skills") or []:
        category = skill["fields"].get("category")
        if category and not frappe.db.exists("Prompt Category", category):
            add(_("Needs the skill category {0}, which this site does not have.").format(category))
    return missing


def _refusal(repo: str, pack_id: str, commit: str | None, metadata: dict, invalid_reason=None) -> str | None:
    """Why `metadata` at `commit` may not be installed, or None."""
    entry = sync.matching_block_entry(repo, pack_id, commit, metadata)
    if entry:
        return entry.reason or _("Blocked by the marketplace.")
    if invalid_reason:
        return invalid_reason
    missing = missing_requirements(metadata)
    return " ".join(missing) if missing else None


# --- records -----------------------------------------------------------------------------


def _slug_taken(slug: str) -> bool:
    return bool(
        frappe.db.exists(PAGE, slug) or frappe.db.exists(PAGE, {"slug": slug, "visibility": "Shared"})
    )


def _free_slug(slug: str) -> str:
    candidate, n = slug, 1
    while _slug_taken(candidate):
        n += 1
        candidate = f"{slug}-{n}"
    return candidate


def _clashes(item: Item) -> bool:
    if item.doctype == PAGE:
        return _slug_taken(item.key)
    return bool(frappe.db.exists(item.doctype, {ID_FIELD[item.doctype]: item.key}))


def _set_content(doc, item: Item) -> None:
    """Set every content field to the pack's value, so the saved record hashes as the pack does."""
    values = {name: item.spec.get(name) for name in CONTENT_FIELDS[item.doctype]}
    if item.doctype == PROMPT:
        values["arguments"] = [
            {**{key: row.get(key) for key in ARGUMENT_KEYS}, "is_required": cint(row.get("is_required"))}
            for row in item.spec.get("arguments") or []
        ]
    doc.update(values)
    doc.content_hash = item.hash
    # Frappe would fill a field the pack left empty with its default, and the hash would differ.
    doc.dont_update_if_missing = list(values)
    for row in doc.get("arguments") or []:
        row.dont_update_if_missing = list(ARGUMENT_KEYS)


def _create(installed: str, item: Item, roles: list[str]) -> str | None:
    """Create the record for `item`; None when a skill or prompt id is already taken."""
    if item.doctype == PAGE:
        values = {
            "title": item.title,
            "description": item.spec.get("description"),
            "slug": _free_slug(item.key),
            "visibility": "Shared",
            "published": 0,
            "origin": "Marketplace",
            "roles": [{"role": role} for role in roles if frappe.db.exists("Role", role)],
        }
    elif _clashes(item):
        return None
    else:
        values = {
            ID_FIELD[item.doctype]: item.key,
            "status": "Published",
            "visibility": "Public",
            "owner_user": frappe.session.user,
        }
    doc = frappe.get_doc({"doctype": item.doctype, "marketplace_pack": installed, **values})
    _set_content(doc, item)
    doc.insert()
    return doc.name


def _delete_if_ours(installed: str, doctype: str, name: str) -> str | None:
    if frappe.db.get_value(doctype, name, "marketplace_pack") != installed:
        return None
    frappe.delete_doc(doctype, name)
    return name


def _apply_items(installed, metadata: dict, page_roles: dict) -> tuple[list[str], list[str]]:
    """Bring the pack's records to `metadata`; return (skipped keys, deleted record names)."""
    current = {(row.item_doctype, row.item_key): row.item_name for row in installed.items}
    rows, skipped = [], []
    for item in _items(metadata):
        name = current.pop((item.doctype, item.key), None)
        if name and frappe.db.exists(item.doctype, name):
            doc = frappe.get_doc(item.doctype, name)
            if doc.content_hash != item.hash:
                _set_content(doc, item)
                doc.save()
        else:
            name = _create(installed.name, item, page_roles.get(item.key) or [])
            if not name:
                skipped.append(item.key)
                continue
        rows.append({"item_doctype": item.doctype, "item_name": name, "item_key": item.key})
    deleted = [
        name for (doctype, _key), name in current.items() if _delete_if_ours(installed.name, doctype, name)
    ]
    installed.set("items", rows)
    return skipped, deleted


def _status(installed) -> str:
    catalogue = frappe.db.get_value(
        PACK,
        {"repo": installed.repo, "pack_id": installed.pack_id},
        ["commit", "version", "min_fac_version"],
        as_dict=True,
    )
    if not catalogue:
        return "Installed"
    return sync._installed_status(
        installed.installed_commit,
        installed.installed_version,
        catalogue.commit,
        catalogue.version,
        catalogue.min_fac_version,
    )


def _widened_pages(old: dict, new: dict) -> list[dict]:
    """Pages of `new` that may read or change more than the same page in `old`; new pages count."""
    before = {page["slug"]: page.get("manifest") for page in old.get("pages") or []}
    return [
        page
        for page in new.get("pages") or []
        if widens(before.get(page["slug"]), page.get("manifest") or {})
    ]


def _move_to(installed, target: dict, commit: str | None, by_scheduler: bool, reason: str | None) -> dict:
    if not reason and by_scheduler and _widened_pages(_json(installed.installed_metadata), target):
        reason = WIDENS
    if reason:
        if by_scheduler:
            return {"applied": False, "reason": reason}
        frappe.throw(reason)
    with _installing():
        skipped, deleted = _apply_items(installed, target, {})
    installed.previous_commit = installed.installed_commit
    installed.previous_metadata = _json(installed.installed_metadata)
    installed.installed_commit = commit
    installed.installed_version = target.get("version")
    installed.installed_metadata = target
    installed.status = _status(installed)
    installed.save()
    sync.apply_stored_blocklist(installed.repo)
    return {"applied": True, "skipped": skipped, "deleted": deleted}


def _catalogue_row(installed) -> dict:
    row = frappe.db.get_value(
        PACK,
        {"repo": installed.repo, "pack_id": installed.pack_id},
        ["name", "commit", "version", "metadata", "invalid_reason"],
        as_dict=True,
    )
    if not row:
        frappe.throw(_("This pack is no longer listed in its repository."))
    return row


# --- public API --------------------------------------------------------------------------


def _preview_url(repo_url: str, commit: str, path: str | None) -> str | None:
    if not path:
        return None
    addr = parse_url(repo_url)
    if addr.host == "github":
        return f"https://raw.githubusercontent.com/{addr.owner}/{addr.name}/{commit}/{path}"
    return f"https://gitlab.com/{addr.owner}/{addr.name}/-/raw/{commit}/{path}"


def preview_install(pack: str) -> dict:
    row = frappe.get_doc(PACK, pack)
    metadata = _json(row.metadata)
    repo_url = frappe.db.get_value(REPO, row.repo, "url")
    return {
        "title": row.title,
        "author": row.author,
        "repo_url": repo_url,
        "commit": row.commit,
        "version": row.version,
        "min_fac_version": row.min_fac_version,
        "blocked": bool(row.blocked),
        "block_reason": row.block_reason,
        "invalid_reason": row.invalid_reason,
        "missing": missing_requirements(metadata),
        "items": [
            {"kind": KIND[item.doctype], "key": item.key, "title": item.title, "clash": _clashes(item)}
            for item in _items(metadata)
        ],
        "pages": [
            {
                "slug": page["slug"],
                "title": page["title"],
                "describe": describe(page.get("manifest") or {}),
                "suggested_roles_here": [
                    role for role in page.get("suggested_roles") or [] if frappe.db.exists("Role", role)
                ],
                "preview_url": _preview_url(repo_url, row.commit, page.get("preview_path")),
            }
            for page in metadata.get("pages") or []
        ],
    }


def install_pack(pack: str, page_roles: dict[str, list[str]] | None = None) -> dict:
    """Create the pack's records; return the FAC Installed Pack name and the item keys skipped."""
    row = frappe.get_doc(PACK, pack)
    if frappe.db.exists(INSTALLED, {"repo": row.repo, "pack_id": row.pack_id}):
        frappe.throw(_("This pack is already installed. Update it instead."))
    metadata = _json(row.metadata)
    if row.blocked:
        frappe.throw(row.block_reason or _("Blocked by the marketplace."))
    reason = _refusal(row.repo, row.pack_id, row.commit, metadata, row.invalid_reason)
    if reason:
        frappe.throw(reason)
    installed = frappe.get_doc(
        {
            "doctype": INSTALLED,
            "repo": row.repo,
            "pack_id": row.pack_id,
            "title": row.title,
            "status": "Installed",
            "installed_by": frappe.session.user,
            "installed_on": frappe.utils.now_datetime(),
            "installed_commit": row.commit,
            "installed_version": row.version,
            "installed_metadata": metadata,
        }
    ).insert()
    with _installing():
        skipped, _deleted = _apply_items(installed, metadata, page_roles or {})
    installed.save()
    return {"installed": installed.name, "skipped": skipped}


def preview_update(installed: str) -> dict:
    doc = frappe.get_doc(INSTALLED, installed)
    row = _catalogue_row(doc)
    old, new = _json(doc.installed_metadata), _json(row.metadata)
    before = {(item.doctype, item.key): item.hash for item in _items(old)}
    after = {(item.doctype, item.key): item.hash for item in _items(new)}
    widened = _widened_pages(old, new)
    return {
        "from_version": doc.installed_version,
        "to_version": row.version,
        "from_commit": doc.installed_commit,
        "to_commit": row.commit,
        "added": [key for (doctype, key) in after if (doctype, key) not in before],
        "removed": [key for (doctype, key) in before if (doctype, key) not in after],
        "changed": [
            key for (doctype, key), digest in after.items() if before.get((doctype, key), digest) != digest
        ],
        "widens": bool(widened),
        "widened_pages": [
            {"slug": page["slug"], "title": page["title"], "describe": describe(page.get("manifest") or {})}
            for page in widened
        ],
        "missing": missing_requirements(new),
        "refusal": _refusal(doc.repo, doc.pack_id, row.commit, new, row.invalid_reason),
    }


def update_pack(installed: str, by_scheduler: bool = False) -> dict:
    """Move the pack's records to the catalogue version, keeping names, roles and sharing."""
    doc = frappe.get_doc(INSTALLED, installed)
    row = _catalogue_row(doc)
    reason = (
        _("This pack is already up to date.")
        if row.commit == doc.installed_commit
        else _refusal(doc.repo, doc.pack_id, row.commit, _json(row.metadata), row.invalid_reason)
    )
    return _move_to(doc, _json(row.metadata), row.commit, by_scheduler, reason)


def rollback_pack(installed: str) -> dict:
    """Move the pack's records back to the version installed before the last update."""
    doc = frappe.get_doc(INSTALLED, installed)
    target = _json(doc.previous_metadata)
    if not target:
        frappe.throw(_("There is no earlier version to roll back to."))
    reason = _refusal(doc.repo, doc.pack_id, doc.previous_commit, target)
    return _move_to(doc, target, doc.previous_commit, False, reason)


def uninstall_pack(installed: str) -> list[str]:
    """Delete the records still linked to the pack, then the pack; return the deleted names."""
    doc = frappe.get_doc(INSTALLED, installed)
    with _installing():
        deleted = [
            name for row in doc.items if (name := _delete_if_ours(doc.name, row.item_doctype, row.item_name))
        ]
    frappe.delete_doc(INSTALLED, doc.name)
    return deleted


def auto_update_all() -> None:
    """Scheduler step: update packs of auto-update repos unless a page would gain access."""
    repos = frappe.get_all(REPO, filters={"auto_update": 1}, pluck="name")
    if not repos:
        return
    for name in frappe.get_all(
        INSTALLED, filters={"status": "Update available", "repo": ("in", repos)}, pluck="name"
    ):
        frappe.db.savepoint(SAVEPOINT)
        try:
            update_pack(name, by_scheduler=True)
        except Exception:
            frappe.db.rollback(save_point=SAVEPOINT)
            frappe.log_error(title=f"Marketplace auto-update failed: {name}")
        # A scheduler job has no request to commit for it, and each pack's update is kept on its own.
        frappe.db.commit()  # nosemgrep: frappe-manual-commit
