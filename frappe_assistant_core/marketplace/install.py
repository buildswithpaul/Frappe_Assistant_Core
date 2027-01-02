# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Install, update, roll back and uninstall marketplace packs.

Content comes from the catalogue row's stored metadata, so none of this touches the network:
rollback installs from the metadata kept at the previous update.
"""

from dataclasses import dataclass

import frappe
from frappe import _
from frappe.utils import cint

from frappe_assistant_core.marketplace import skipped as skipped_packs
from frappe_assistant_core.marketplace import sync
from frappe_assistant_core.marketplace.fetch import parse_url
from frappe_assistant_core.marketplace.flags import installing
from frappe_assistant_core.marketplace.hashing import ARGUMENT_KEYS, CONTENT_FIELDS, content_hash
from frappe_assistant_core.marketplace.manifest import describe, widens
from frappe_assistant_core.marketplace.read_scope import metadata_read_scope_problems
from frappe_assistant_core.marketplace.sync import INSTALLED, PACK, REPO

PAGE = "FAC Page"
SKILL = "FAC Skill"
PROMPT = "Prompt Template"
KIND = {SKILL: "skills", PROMPT: "prompts", PAGE: "pages"}
ID_FIELD = {SKILL: "skill_id", PROMPT: "prompt_id"}
WIDENS = "manifest widens"
HELD = "rolled back from this commit"
SAVEPOINT = "marketplace_auto_update"


@dataclass
class Item:
    doctype: str
    key: str
    title: str
    # The values the record's content fields are set from.
    spec: dict
    source_path: str | None = None

    @property
    def hash(self) -> str:
        return content_hash(self.doctype, self.spec)


def _items(metadata: dict) -> list[Item]:
    items = [
        Item(
            SKILL, s["skill_id"], s["fields"].get("title") or s["skill_id"], s["fields"], s.get("source_path")
        )
        for s in metadata.get("skills") or []
    ]
    items += [
        Item(
            PROMPT,
            p["prompt_id"],
            p["fields"].get("title") or p["prompt_id"],
            p["fields"],
            p.get("source_path"),
        )
        for p in metadata.get("prompts") or []
    ]
    items += [
        Item(PAGE, page["slug"], page["title"], page, page.get("source_path"))
        for page in metadata.get("pages") or []
    ]
    return items


def _json(value) -> dict:
    return frappe.parse_json(value) if value else {}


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


def _missing_in(requires: dict) -> list[str]:
    """Plain sentences for what one `requires` block names that this site lacks."""
    apps = set(frappe.get_installed_apps())
    missing = [
        _("Needs the {0} app, which is not installed.").format(app)
        for app in _names(requires, "apps")
        if app not in apps
    ]
    missing += [
        _("Needs the {0} doctype, which this site does not have.").format(doctype)
        for doctype in _names(requires, "doctypes")
        if not frappe.db.exists("DocType", doctype)
    ]
    missing += [
        _("Needs the {0} report, which this site does not have.").format(report)
        for report in _names(requires, "reports")
        if not frappe.db.exists("Report", report)
    ]
    missing += [
        _("Needs the field {0}, which this site does not have.").format(spec)
        for spec in _names(requires, "custom_fields")
        if not _has_field(spec)
    ]
    return missing


def _pack_missing(metadata: dict) -> list[str]:
    """What the pack itself, rather than one of its pages, needs and this site lacks."""
    missing = _missing_in(metadata.get("requires") or {})
    for skill in metadata.get("skills") or []:
        category = skill["fields"].get("category")
        if category and not frappe.db.exists("Prompt Category", category):
            missing.append(_("Needs the skill category {0}, which this site does not have.").format(category))
    return missing


def _page_missing(page: dict) -> list[str]:
    return _missing_in((page.get("manifest") or {}).get("requires") or {})


def missing_requirements(metadata: dict) -> list[str]:
    """Everything the pack or any of its pages needs that this site lacks, each said once."""
    lines = _pack_missing(metadata)
    for page in metadata.get("pages") or []:
        lines += _page_missing(page)
    return list(dict.fromkeys(lines))


def _refusal_lines(
    repo: str, pack_id: str, commit: str | None, metadata: dict, invalid_reason=None
) -> list[str]:
    """Why `metadata` at `commit` may not be installed, one sentence each; [] when it may."""
    entry = sync.matching_block_entry(repo, pack_id, commit, metadata)
    if entry:
        return [entry.reason or _("Blocked by the marketplace.")]
    if invalid_reason:
        return [invalid_reason]
    return metadata_read_scope_problems(metadata) or missing_requirements(metadata)


def _refusal(repo: str, pack_id: str, commit: str | None, metadata: dict, invalid_reason=None) -> str | None:
    """Why `metadata` at `commit` may not be installed, or None."""
    lines = _refusal_lines(repo, pack_id, commit, metadata, invalid_reason)
    return " ".join(lines) if lines else None


def install_refusal_lines(pack: str) -> list[str]:
    """Why `install_pack` refuses this catalogue row whatever the admin picks; [] when it would not.

    These refusals hold until the catalogue or the site changes, so retrying cannot clear them.
    """
    row = frappe.get_doc(PACK, pack)
    if row.blocked:
        return [row.block_reason or _("Blocked by the marketplace.")]
    return _refusal_lines(row.repo, row.pack_id, row.commit, _json(row.metadata), row.invalid_reason)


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
            # The admin chose its roles in the install dialog, so it opens for them at once.
            "published": 1,
            "origin": "Marketplace",
            "roles": [{"role": role} for role in roles],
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


def _ours(installed: str, doctype: str, name: str | None) -> bool:
    """Whether the record is still the pack's: not deleted on the site nor unlinked from the pack."""
    return bool(name) and frappe.db.get_value(doctype, name, "marketplace_pack") == installed


def _deletable(installed) -> list:
    """The item rows whose records uninstall deletes."""
    return [
        row
        for row in installed.items
        if not row.opted_out and _ours(installed.name, row.item_doctype, row.item_name)
    ]


def _delete_if_ours(installed: str, doctype: str, name: str) -> str | None:
    if not _ours(installed, doctype, name):
        return None
    frappe.delete_doc(doctype, name)
    return name


def _opted_out(installed) -> set[tuple[str, str]]:
    """(doctype, pack key) of every item whose record the admin deleted, which opts the site out.

    A local record made later under the same name is not the pack's either. The opt-out is kept on
    the item row, so it outlasts the update that first finds the record gone.
    """
    return {
        (row.item_doctype, row.item_key)
        for row in installed.items
        if row.opted_out
        or frappe.db.get_value(row.item_doctype, row.item_name, "marketplace_pack") != installed.name
    }


def _opted_out_pages(installed) -> set[str]:
    return {key for doctype, key in _opted_out(installed) if doctype == PAGE}


def _apply_items(installed, metadata: dict, page_roles: dict) -> tuple[list[dict], list[str]]:
    """Bring the pack's records to `metadata`; return (skipped items, deleted record names)."""
    current = {(row.item_doctype, row.item_key): row.item_name for row in installed.items}
    # A blocked pack's items keep the status to restore when it is unblocked (sync.suspend_items).
    suspended = {(row.item_doctype, row.item_key): row.suspended_status for row in installed.items}
    opted_out = _opted_out(installed)
    rows, skipped = [], []
    for item in _items(metadata):
        name = current.pop((item.doctype, item.key), None)
        if (item.doctype, item.key) in opted_out:
            skipped.append({"key": item.key, "reason": _("deleted on this site")})
            rows.append(
                {"item_doctype": item.doctype, "item_name": name, "item_key": item.key, "opted_out": 1}
            )
            continue
        # A record that is no longer linked to the pack is never touched.
        if name and frappe.db.get_value(item.doctype, name, "marketplace_pack") == installed.name:
            doc = frappe.get_doc(item.doctype, name)
            if doc.content_hash != item.hash:
                _set_content(doc, item)
                doc.save()
        else:
            name = _create(installed.name, item, page_roles.get(item.key) or [])
            if not name:
                skipped.append({"key": item.key, "reason": _("already exists on this site")})
                continue
        rows.append(
            {
                "item_doctype": item.doctype,
                "item_name": name,
                "item_key": item.key,
                "suspended_status": suspended.get((item.doctype, item.key)),
            }
        )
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


def _stored_manifests(installed) -> dict[str, dict]:
    """Manifest of each page record still linked to the pack, by the pack's slug."""
    manifests = {}
    for row in installed.items:
        if row.item_doctype != PAGE or row.opted_out:
            continue
        stored = frappe.db.get_value(PAGE, row.item_name, ["manifest", "marketplace_pack"], as_dict=True)
        if stored and stored.marketplace_pack == installed.name:
            manifests[row.item_key] = _json(stored.manifest)
    return manifests


def _widening(installed, new: dict) -> tuple[list[dict], list[dict]]:
    """(pages whose manifest grows, pages new in `new`); pages the site opted out of are left out.

    A manifest grows when it grants more than the installed version's or the stored record's.
    """
    recorded = {
        page["slug"]: page.get("manifest") for page in _json(installed.installed_metadata).get("pages") or []
    }
    stored = _stored_manifests(installed)
    opted_out = _opted_out_pages(installed)
    widened, added = [], []
    for page in new.get("pages") or []:
        slug, manifest = page["slug"], page.get("manifest") or {}
        if slug in opted_out:
            continue
        if slug not in recorded and slug not in stored:
            added.append(page)
        elif widens(recorded.get(slug), manifest) or (slug in stored and widens(stored[slug], manifest)):
            widened.append(page)
    return widened, added


def _widening_message(widened: list[dict], added: list[dict]) -> str:
    parts = []
    if widened:
        parts.append(
            _("These pages would read or change more: {0}.").format(", ".join(p["title"] for p in widened))
        )
    if added:
        parts.append(_("These new pages would be added: {0}.").format(", ".join(p["title"] for p in added)))
    parts.append(_("Review the changes and confirm to go ahead."))
    return " ".join(parts)


def _move_to(
    installed,
    target: dict,
    commit: str | None,
    reason: str | None,
    by_scheduler: bool = False,
    confirmed_commit: str | None = None,
    rollback: bool = False,
) -> dict:
    """Apply `target` at `commit`. `confirmed_commit` is the commit the admin previewed and accepted.

    A rollback holds the commit it leaves, so auto-update does not bring it back, and keeps no
    earlier version: rolling back again would move forward.
    """
    if not reason and confirmed_commit is not None and confirmed_commit != commit:
        reason = _("This pack changed since you previewed it. Review it again.")
    if not reason:
        widened, added = _widening(installed, target)
        if (widened or added) and confirmed_commit != commit:
            reason = WIDENS if by_scheduler else _widening_message(widened, added)
    if reason:
        if by_scheduler:
            return {"applied": False, "reason": reason}
        frappe.throw(reason)
    with installing():
        skipped, deleted = _apply_items(installed, target, {})
    if rollback:
        installed.held_commit = installed.installed_commit
        installed.previous_commit = None
        installed.previous_metadata = None
    else:
        installed.held_commit = None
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


def _host_url(repo_url: str, commit: str, path: str | None, view: str) -> str | None:
    """Link to `path` at `commit` on the repo's host; `view` is raw, blob or tree."""
    if not path:
        return None
    addr = parse_url(repo_url)
    if addr.host == "github":
        if view == "raw":
            return f"https://raw.githubusercontent.com/{addr.owner}/{addr.name}/{commit}/{path}"
        return f"https://github.com/{addr.owner}/{addr.name}/{view}/{commit}/{path}"
    return f"https://gitlab.com/{addr.owner}/{addr.name}/-/{view}/{commit}/{path}"


def preview_urls(repo_url: str, commit: str, page: dict) -> list[str]:
    """Where a page's screenshots load from: the repo's host, at `commit`."""
    return [_host_url(repo_url, commit, path, "raw") for path in page.get("preview_paths") or []]


def first_preview_url(repo_url: str, commit: str, metadata: dict) -> str | None:
    """A pack's thumbnail: the first screenshot of its first page that has one."""
    for page in metadata.get("pages") or []:
        urls = preview_urls(repo_url, commit, page)
        if urls:
            return urls[0]
    return None


def _source_url(repo_url: str, commit: str, item: Item) -> str | None:
    return _host_url(repo_url, commit, item.source_path, "tree" if item.doctype == PAGE else "blob")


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
        "read_scope_problems": metadata_read_scope_problems(metadata),
        "pack_missing": _pack_missing(metadata),
        "items": [
            {
                "kind": KIND[item.doctype],
                "key": item.key,
                "title": item.title,
                "description": item.spec.get("description"),
                "clash": _clashes(item),
                "source_url": _source_url(repo_url, row.commit, item),
            }
            for item in _items(metadata)
        ],
        "pages": [
            {
                "slug": page["slug"],
                "title": page["title"],
                "description": page.get("description"),
                "describe": describe(page.get("manifest") or {}),
                "suggested_roles_here": [
                    role for role in page.get("suggested_roles") or [] if frappe.db.exists("Role", role)
                ],
                "missing": _page_missing(page),
                "preview_urls": preview_urls(repo_url, row.commit, page),
                "source_url": _host_url(repo_url, row.commit, page.get("source_path"), "tree"),
            }
            for page in metadata.get("pages") or []
        ],
    }


def installed_contents(installed: str) -> dict:
    """What the site runs from an installed pack: its version, its pages' stored access, its records.

    Links point at the installed commit, so they show the code on the site rather than the catalogue's.
    """
    doc = frappe.get_doc(INSTALLED, installed)
    metadata = _json(doc.installed_metadata)
    repo_url = frappe.db.get_value(REPO, doc.repo, "url")
    commit = doc.installed_commit
    stored = _stored_manifests(doc)
    titles = {(item.doctype, item.key): item.title for item in _items(metadata)}
    deletable = {row.name for row in _deletable(doc)}
    return {
        "version": doc.installed_version,
        "commit": commit,
        "repo_url": repo_url,
        "items": [
            {
                "kind": KIND[item.doctype],
                "key": item.key,
                "title": item.title,
                "description": item.spec.get("description"),
                "source_url": _source_url(repo_url, commit, item),
            }
            for item in _items(metadata)
            if item.doctype != PAGE
        ],
        "pages": [
            {
                "slug": page["slug"],
                "title": page["title"],
                "description": page.get("description"),
                "describe": describe(stored[page["slug"]]),
                "preview_urls": preview_urls(repo_url, commit, page),
                "source_url": _host_url(repo_url, commit, page.get("source_path"), "tree"),
            }
            for page in metadata.get("pages") or []
            if page["slug"] in stored
        ],
        "records": [
            {
                "doctype": row.item_doctype,
                "name": row.item_name,
                "key": row.item_key,
                "title": titles.get((row.item_doctype, row.item_key)) or row.item_key,
                "deletable": row.name in deletable,
            }
            for row in doc.items
        ],
    }


def install_pack(pack: str, page_roles: dict[str, list[str]] | None, expected_commit: str) -> dict:
    """Create the pack's records; return the FAC Installed Pack name and the items skipped.

    `expected_commit` is the commit the admin reviewed in preview_install.
    """
    row = frappe.get_doc(PACK, pack)
    if row.commit != expected_commit:
        frappe.throw(_("This pack changed since you opened it. Review it again."))
    if frappe.db.exists(INSTALLED, {"repo": row.repo, "pack_id": row.pack_id}):
        frappe.throw(_("This pack is already installed. Update it instead."))
    metadata = _json(row.metadata)
    if row.blocked:
        frappe.throw(row.block_reason or _("Blocked by the marketplace."))
    unknown = sorted(
        {
            role
            for roles in (page_roles or {}).values()
            for role in roles or []
            if not frappe.db.exists("Role", role)
        }
    )
    if unknown:
        frappe.throw(_("These roles do not exist on this site: {0}.").format(", ".join(unknown)))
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
    with installing():
        left_out, _deleted = _apply_items(installed, metadata, page_roles or {})
    installed.save()
    if frappe.db.get_value(REPO, row.repo, "is_official"):
        skipped_packs.forget(row.pack_id)
    return {"installed": installed.name, "skipped": left_out}


def _preview_move(doc, target: dict, version: str | None, commit: str | None, invalid_reason=None) -> dict:
    before = {(item.doctype, item.key): item.hash for item in _items(_json(doc.installed_metadata))}
    after = {(item.doctype, item.key): item.hash for item in _items(target)}
    widened, added = _widening(doc, target)
    return {
        "from_version": doc.installed_version,
        "to_version": version,
        "from_commit": doc.installed_commit,
        "to_commit": commit,
        "added": [key for (doctype, key) in after if (doctype, key) not in before],
        "removed": [key for (doctype, key) in before if (doctype, key) not in after],
        "changed": [
            key for (doctype, key), digest in after.items() if before.get((doctype, key), digest) != digest
        ],
        "widens": bool(widened or added),
        "widened_pages": [
            {
                "slug": page["slug"],
                "title": page["title"],
                "new": page in added,
                "describe": describe(page.get("manifest") or {}),
            }
            for page in widened + added
        ],
        "opted_out": sorted(key for _doctype, key in _opted_out(doc)),
        "missing": missing_requirements(target),
        "refusal": _refusal(doc.repo, doc.pack_id, commit, target, invalid_reason),
    }


def _previous(doc) -> dict:
    target = _json(doc.previous_metadata)
    if not target:
        frappe.throw(_("There is no earlier version to roll back to."))
    return target


def preview_update(installed: str) -> dict:
    doc = frappe.get_doc(INSTALLED, installed)
    row = _catalogue_row(doc)
    return _preview_move(doc, _json(row.metadata), row.version, row.commit, row.invalid_reason)


def preview_rollback(installed: str) -> dict:
    doc = frappe.get_doc(INSTALLED, installed)
    target = _previous(doc)
    return _preview_move(doc, target, target.get("version"), doc.previous_commit)


def update_pack(installed: str, by_scheduler: bool = False, confirmed_commit: str | None = None) -> dict:
    """Move the pack's records to the catalogue version, keeping names, roles and sharing.

    A version that lets a page read or change more, or adds a page, runs only when
    `confirmed_commit` is the catalogue commit the admin previewed; the scheduler never confirms.
    The scheduler also skips the commit the admin last rolled back from.
    """
    doc = frappe.get_doc(INSTALLED, installed)
    row = _catalogue_row(doc)
    if by_scheduler and doc.held_commit and row.commit == doc.held_commit:
        return {"applied": False, "reason": HELD}
    target = _json(row.metadata)
    reason = (
        _("This pack is already up to date.")
        if row.commit == doc.installed_commit or not sync.is_newer(row.version, doc.installed_version)
        else _refusal(doc.repo, doc.pack_id, row.commit, target, row.invalid_reason)
    )
    return _move_to(doc, target, row.commit, reason, by_scheduler, None if by_scheduler else confirmed_commit)


def rollback_pack(installed: str, confirmed_commit: str | None = None) -> dict:
    """Move the pack's records back to the version installed before the last update."""
    doc = frappe.get_doc(INSTALLED, installed)
    target = _previous(doc)
    reason = _refusal(doc.repo, doc.pack_id, doc.previous_commit, target)
    return _move_to(
        doc, target, doc.previous_commit, reason, confirmed_commit=confirmed_commit, rollback=True
    )


def uninstall_pack(installed: str) -> list[str]:
    """Delete the records still linked to the pack, then the pack; return the deleted names."""
    doc = frappe.get_doc(INSTALLED, installed)
    with installing():
        deleted = [
            name
            for row in _deletable(doc)
            if (name := _delete_if_ours(doc.name, row.item_doctype, row.item_name))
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
