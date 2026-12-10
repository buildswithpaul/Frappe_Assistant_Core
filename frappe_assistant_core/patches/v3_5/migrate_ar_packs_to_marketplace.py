# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC Cloud tenants get the AR packs they had enabled from the official marketplace repo."""

import frappe

from frappe_assistant_core.marketplace import migration


def execute():
    migration.mark(migration.PENDING)
    # An unreachable AR or GitHub leaves the site pending for the scheduler; it must not stop a migrate.
    try:
        migration.migrate()
    except Exception:
        frappe.log_error(title="Marketplace migration: first attempt failed")
