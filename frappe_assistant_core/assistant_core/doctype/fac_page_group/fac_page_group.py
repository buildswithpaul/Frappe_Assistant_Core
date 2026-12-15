# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Several shared FAC Pages shown as tabs in one app, at /fac-app/group/<name>/app.

A group grants nothing: each viewer sees only the pages they could already open (see
chat/page_app/access.py), so it holds only pages that open for other people.
"""

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint

from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import (
    SHARED,
    SLUG_MAX_LENGTH,
    SLUG_PATTERN,
)


class FACPageGroup(Document):
    def validate(self):
        self.validate_slug()
        self.validate_pages()

    def validate_slug(self):
        if len(self.slug or "") > SLUG_MAX_LENGTH or not SLUG_PATTERN.match(self.slug or ""):
            frappe.throw(
                _(
                    "Slug must be lower-case letters and digits in words joined by single hyphens, "
                    "at most {0} characters."
                ).format(SLUG_MAX_LENGTH)
            )

    def validate_pages(self):
        names = [row.page for row in self.pages]
        if not names:
            frappe.throw(_("Add at least one page."))
        pages = {
            page.name: page
            for page in frappe.get_all(
                "FAC Page",
                filters={"name": ["in", names]},
                fields=["name", "title", "visibility", "published"],
            )
        }
        seen = set()
        for name in names:
            page = pages.get(name)
            title = page.title if page else name
            if name in seen:
                frappe.throw(_("{0} is in this group twice.").format(title))
            seen.add(name)
            if not page or page.visibility != SHARED or not cint(page.published):
                frappe.throw(
                    _("{0} is not a shared, published page. Only those can be in a group.").format(title)
                )
