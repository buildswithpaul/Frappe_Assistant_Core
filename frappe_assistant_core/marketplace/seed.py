# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The official marketplace repo every site starts with."""

import frappe

OFFICIAL_REPO_URL = "https://github.com/FAC-Suite/fac-marketplace"
SEEDING_FLAG = "fac_marketplace_seeding"


def ensure_official_repo() -> str:
    """Create the official repo row if it is missing and return its name."""
    existing = frappe.db.get_value("FAC Marketplace Repo", {"url": OFFICIAL_REPO_URL}, "name")
    if existing:
        return existing

    setattr(frappe.flags, SEEDING_FLAG, True)
    try:
        repo = frappe.get_doc(
            {
                "doctype": "FAC Marketplace Repo",
                "url": OFFICIAL_REPO_URL,
                "title": "FAC Marketplace",
                "is_official": 1,
                "auto_update": 1,
            }
        ).insert(ignore_permissions=True)
    finally:
        setattr(frappe.flags, SEEDING_FLAG, False)
    return repo.name
