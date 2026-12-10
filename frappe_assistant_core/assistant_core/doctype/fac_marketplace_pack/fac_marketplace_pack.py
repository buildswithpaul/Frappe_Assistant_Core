# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""One pack as listed in a repository, with the parsed pack.json in metadata."""

import frappe
from frappe import _
from frappe.model.document import Document


class FACMarketplacePack(Document):
    def validate(self):
        duplicate = frappe.db.exists(
            "FAC Marketplace Pack",
            {"repo": self.repo, "pack_id": self.pack_id, "name": ["!=", self.name]},
        )
        if duplicate:
            frappe.throw(_("Pack {0} is already listed for this repository.").format(self.pack_id))
