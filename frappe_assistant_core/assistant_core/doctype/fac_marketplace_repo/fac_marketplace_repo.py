# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A git repository that publishes marketplace packs."""

import frappe
from frappe import _
from frappe.model.document import Document

from frappe_assistant_core.marketplace.seed import SEEDING_FLAG


class FACMarketplaceRepo(Document):
    def validate(self):
        self.validate_is_official()

    def validate_is_official(self):
        if getattr(frappe.flags, SEEDING_FLAG, False):
            return
        if self.is_new():
            changed = bool(self.is_official)
        else:
            changed = self.has_value_changed("is_official")
        if changed:
            frappe.throw(_("Only the installer can mark a repository as official."))
