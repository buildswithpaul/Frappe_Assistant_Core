# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful,
# but WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the GNU Affero General Public License
# along with this program.  If not, see <https://www.gnu.org/licenses/>.

"""
Copy marketplace record tool for the Core plugin.
A record a marketplace pack installed is read-only; this makes the editable copy to change instead.
"""

from typing import Any, Dict, Optional

import frappe
from frappe import _

from frappe_assistant_core.core.base_tool import BaseTool, exception_message, one_line
from frappe_assistant_core.marketplace.local_copy import COPY_ID_FIELD, make_local_copy
from frappe_assistant_core.utils.customisation import fac_page_url


class CopyMarketplaceRecord(BaseTool):
    """Make a private, editable copy of a page, skill or prompt template from a marketplace pack."""

    def __init__(self):
        super().__init__()
        self.name = "copy_marketplace_record"
        self.description = (
            "Make an editable copy of a FAC Page, FAC Skill or Prompt Template that a marketplace "
            "pack installed (a record with marketplace_pack set). Those records are read-only, so "
            "update_document on them fails: when the user asks to change one, copy it with this "
            "tool, then edit the copy with update_document. The copy is the user's own: a page "
            "copy is personal and unpublished, a skill or prompt copy is a private draft. Pack "
            "updates never change the copy, and the original stays installed."
        )
        self.category = "Marketplace"
        # Permission is checked per record: write on a page (its script is copied), read otherwise.
        self.requires_permission = None
        self.inputSchema = {
            "type": "object",
            "properties": {
                "doctype": {
                    "type": "string",
                    "enum": sorted(COPY_ID_FIELD),
                    "description": "The record's DocType.",
                },
                "name": {
                    "type": "string",
                    "description": "The marketplace record's name, as get_document or list_documents shows it.",
                },
            },
            "required": ["doctype", "name"],
        }

    def confirmation(self, arguments: Dict[str, Any]) -> Optional[str]:
        if not isinstance(arguments, dict):
            return None
        doctype, name = arguments.get("doctype"), arguments.get("name")
        if not (isinstance(doctype, str) and isinstance(name, str) and name.strip()):
            return None
        return _("Make an editable copy of the marketplace {0} {1}?").format(
            one_line(doctype), one_line(name)
        )

    def execute(self, arguments: Dict[str, Any]) -> Dict[str, Any]:
        doctype, name = arguments.get("doctype"), arguments.get("name")
        if doctype in COPY_ID_FIELD and not frappe.db.exists(doctype, name):
            return {"success": False, "error": _("{0} {1} not found").format(doctype, name)}
        try:
            copy_name = make_local_copy(doctype, name)
        except (frappe.ValidationError, frappe.PermissionError) as error:
            return {
                "success": False,
                "error": exception_message(error, _("You can't copy {0} {1}.").format(doctype, name)),
            }
        result = {
            "success": True,
            "doctype": doctype,
            "name": copy_name,
            "copied_from": name,
            "message": _("Copied to {0}. Edit the copy with update_document.").format(copy_name),
        }
        if doctype == "FAC Page":
            result["page_url"] = fac_page_url(copy_name)
        return result


copy_marketplace_record = CopyMarketplaceRecord
