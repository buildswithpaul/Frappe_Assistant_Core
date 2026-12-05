# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for FAC Page Group: several shared pages shown as tabs in one app."""

import frappe

from frappe_assistant_core.tests.test_page_app import PageAppTestCase, _shared_page


def _group(pages: list[str], slug: str | None = None, title: str = "Sales") -> str:
    """A group as a System Manager's Desk form or FACO's create_document saves it."""
    doc = frappe.get_doc(
        {
            "doctype": "FAC Page Group",
            "title": title,
            "slug": slug or f"group-{frappe.generate_hash(length=8).lower()}",
            "pages": [{"page": page} for page in pages],
        }
    )
    doc.insert()
    return doc.name


def _rows(group: str) -> list[str]:
    return [row.page for row in frappe.get_doc("FAC Page Group", group).pages]


class TestFacPageGroup(PageAppTestCase):
    def test_a_group_needs_a_page(self):
        with self.assertRaises(frappe.ValidationError):
            _group([])

    def test_a_page_cannot_be_in_a_group_twice(self):
        page = _shared_page()
        with self.assertRaises(frappe.ValidationError):
            _group([page, page])

    def test_a_personal_page_is_refused(self):
        name = self.personal_page(self.desk_user("owner"))
        with self.assertRaises(frappe.ValidationError) as caught:
            _group([name])
        self.assertIn("My planner", str(caught.exception))

    def test_a_draft_is_refused(self):
        page = _shared_page(published=0, title="Draft board")
        with self.assertRaises(frappe.ValidationError) as caught:
            _group([page])
        self.assertIn("Draft board", str(caught.exception))

    def test_a_bad_slug_is_refused(self):
        with self.assertRaises(frappe.ValidationError):
            _group([_shared_page()], slug="Sales Board")

    def test_rows_keep_their_order(self):
        a, b, c = _shared_page(), _shared_page(), _shared_page()
        self.assertEqual(_rows(_group([c, a, b])), [c, a, b])

    def test_deleting_a_page_removes_it_from_groups(self):
        page, other = _shared_page(), _shared_page()
        first, second = _group([page, other]), _group([page])
        frappe.delete_doc("FAC Page", page)
        self.assertEqual(_rows(first), [other])
        self.assertEqual(_rows(second), [])
        self.assertTrue(frappe.db.exists("FAC Page Group", second))

    def test_only_system_managers_can_build_a_group(self):
        self.assertFalse(frappe.has_permission("FAC Page Group", "create", user=self.desk_user("member")))
        manager = self.desk_user("manager", roles=("System Manager",))
        self.assertTrue(frappe.has_permission("FAC Page Group", "create", user=manager))
