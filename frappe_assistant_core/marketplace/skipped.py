# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Packs the AR-pack migration could not install because the site lacks something they need.

Kept as a site default so the Marketplace can tell an admin which packs to install by hand once
the requirement is met; installing such a pack takes it off the list. Imported by both the
migration and the installer, so it imports neither.
"""

import json

import frappe

SKIPPED_KEY = "fac_marketplace_ar_migration_skipped"


def skipped() -> list[dict]:
    """[{pack_id, title, missing: [sentence, ...]}] in the order the migration met them."""
    raw = frappe.db.get_default(SKIPPED_KEY)
    try:
        entries = json.loads(raw) if raw else []
    except ValueError:
        return []
    return [entry for entry in entries if isinstance(entry, dict)] if isinstance(entries, list) else []


def record(entries: list[dict]) -> None:
    frappe.db.set_default(SKIPPED_KEY, json.dumps(entries))


def forget(pack_id: str) -> None:
    entries = skipped()
    remaining = [entry for entry in entries if entry.get("pack_id") != pack_id]
    if len(remaining) != len(entries):
        record(remaining)
