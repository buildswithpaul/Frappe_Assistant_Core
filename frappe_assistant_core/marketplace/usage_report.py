# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The marketplace section of the FAC Cloud heartbeat's site profile.

Use of an installed pack's items, or of local copies of them, is reported under the pack's
`repo#pack_id` key. The site's own skills, prompts and pages are reported only as totals, so
no own item's name leaves the site. Turns are reported per user and surface only.
"""

from collections import defaultdict
from urllib.parse import urlsplit

import frappe
from frappe.utils import add_days, getdate, nowdate

from frappe_assistant_core.marketplace.sync import INSTALLED, REPO
from frappe_assistant_core.marketplace.usage import DOCTYPE, flush_usage_counts

WINDOW_DAYS = 7
MAX_PACKS = 50
MAX_SURFACE_USERS = 200
ITEM_KINDS = ("page_open", "skill_read", "prompt_use")
ITEM_DOCTYPES = ("FAC Skill", "Prompt Template", "FAC Page")
OWN = None


def repo_key(url: str) -> str:
    """Host and path of a repo URL, lower-case, without scheme, credentials, `.git` or trailing `/`."""
    parts = urlsplit((url or "").strip())
    path = parts.path.rstrip("/").removesuffix(".git").rstrip("/")
    return f"{parts.hostname or ''}{path}".lower()


def marketplace_section(today: str | None = None) -> dict:
    """The payload FAC Cloud receives as `site_profile["marketplace"]`, for the last 7 days."""
    today = today or nowdate()
    flush_usage_counts()
    installed = _installed_packs()
    rows = frappe.get_all(
        DOCTYPE,
        filters={"day": ["between", [add_days(today, 1 - WINDOW_DAYS), today]]},
        fields=["day", "kind", "item_doctype", "item_name", "user", "count"],
    )
    pack_of = _pack_keys(rows, {name: pack["key"] for name, pack in installed.items()})
    listed = sorted(installed.values(), key=lambda pack: pack["installed_on"] or "", reverse=True)[:MAX_PACKS]
    reported = {pack["key"] for pack in listed}

    days = defaultdict(
        lambda: {"groups": defaultdict(_empty_counts), "turns": defaultdict(lambda: defaultdict(int))}
    )
    for row in rows:
        day = days[getdate(row.day).isoformat()]
        if row.kind == "turn":
            day["turns"][row.user][row.item_name] += row.count
            continue
        group = pack_of.get((row.item_doctype, row.item_name), OWN)
        if group is not OWN and group not in reported:
            continue
        counts = day["groups"][group]
        counts[row.kind] += row.count
        counts["users"].add(row.user)

    return {
        "packs": [{key: value for key, value in pack.items() if key != "key"} for pack in listed],
        "days": [_day_entry(day, days[day]) for day in sorted(days, reverse=True)],
    }


def _installed_packs() -> dict:
    """Every installed pack, by name, as the packs list reports it plus its `repo#pack_id` key."""
    packs = frappe.get_all(
        INSTALLED,
        fields=["name", "repo", "pack_id", "installed_version", "status", "installed_on"],
    )
    if not packs:
        return {}
    urls = dict(
        frappe.get_all(
            REPO, filters={"name": ["in", {p.repo for p in packs}]}, fields=["name", "url"], as_list=True
        )
    )
    items = frappe.get_all(
        "FAC Installed Pack Item",
        filters={"parenttype": INSTALLED, "parent": ["in", [p.name for p in packs]]},
        fields=["parent", "opted_out"],
    )
    result = {}
    for pack in packs:
        repo = repo_key(urls.get(pack.repo))
        own_items = [item for item in items if item.parent == pack.name]
        result[pack.name] = {
            "key": f"{repo}#{pack.pack_id}",
            "repo": repo,
            "pack_id": pack.pack_id,
            "version": pack.installed_version,
            "status": pack.status,
            "installed_on": pack.installed_on and getdate(pack.installed_on).isoformat(),
            "items": len(own_items),
            "opted_out": sum(1 for item in own_items if item.opted_out),
        }
    return result


def _pack_keys(rows: list, pack_keys: dict) -> dict:
    """(item_doctype, item_name) -> pack key for every counted item of an installed pack.

    An item is the pack's when it was installed by it, or is a local copy of a record that was.
    """
    names = defaultdict(set)
    for row in rows:
        if row.kind in ITEM_KINDS and row.item_doctype in ITEM_DOCTYPES:
            names[row.item_doctype].add(row.item_name)

    result = {}
    for doctype, items in names.items():
        records = frappe.get_all(
            doctype,
            filters={"name": ["in", list(items)]},
            fields=["name", "marketplace_pack", "copied_from"],
        )
        copies = {}
        for record in records:
            if record.marketplace_pack in pack_keys:
                result[(doctype, record.name)] = pack_keys[record.marketplace_pack]
            elif record.copied_from:
                copies[record.name] = record.copied_from
        if not copies:
            continue
        originals = dict(
            frappe.get_all(
                doctype,
                filters={"name": ["in", list(set(copies.values()))]},
                fields=["name", "marketplace_pack"],
                as_list=True,
            )
        )
        for copy, original in copies.items():
            if originals.get(original) in pack_keys:
                result[(doctype, copy)] = pack_keys[originals[original]]
    return result


def _empty_counts() -> dict:
    return {"page_open": 0, "skill_read": 0, "prompt_use": 0, "users": set()}


def _day_entry(day: str, usage: dict) -> dict:
    groups = {group: {**counts, "users": len(counts["users"])} for group, counts in usage["groups"].items()}
    entry = {"day": day, "packs": {key: counts for key, counts in groups.items() if key is not OWN}}
    own = groups.get(OWN)
    if own and any(own[kind] for kind in ITEM_KINDS):
        entry["own"] = own
    busiest = sorted(usage["turns"].items(), key=lambda turns: (-sum(turns[1].values()), turns[0]))
    entry["surfaces"] = {user: dict(turns) for user, turns in busiest[:MAX_SURFACE_USERS]}
    return entry
