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
The tax rows of an ERPNext tax template.

Desk copies a template's rows into the document when the user picks one. ERPNext's server does so
only with "Automatically Add Taxes from Taxes and Charges Template" on, so without this a record
saved through a tool names a template and carries no tax.
"""

from typing import Any, Dict, Optional

import frappe
from frappe import _

TEMPLATE_FIELD = "taxes_and_charges"


def apply_tax_template(doc: Any, data: Dict[str, Any], previous: Optional[str] = None) -> None:
    """Replace the tax rows with those of the template ``data`` picks, as Desk does.

    Rows given in ``data`` win, and a template the document already had (``previous``) changes
    nothing. A template that does not exist is left for Frappe's link validation to report.
    """
    template = data.get(TEMPLATE_FIELD)
    if not template or template == previous or "taxes" in data:
        return
    if not hasattr(doc, "append_taxes_from_master"):
        return
    template_doctype = doc.meta.get_field(TEMPLATE_FIELD).options
    if not frappe.db.exists(template_doctype, template):
        return
    # append_taxes_from_master checks nothing, and the rows hold the template's accounts and rates.
    # Desk's own fetch of them (get_taxes_and_charges) asks for the same.
    if not frappe.has_permission(template_doctype, "select", template):
        frappe.throw(
            _("You do not have permission to use the tax template {0}.").format(template),
            frappe.PermissionError,
        )
    doc.set("taxes", [])
    doc.append_taxes_from_master()
