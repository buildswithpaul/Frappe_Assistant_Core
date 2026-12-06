# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for the Page Context a chat message carries while a FAC Page is open beside the chat."""

import frappe

from frappe_assistant_core.chat.api.chat.messages import _stored_page_addendum
from frappe_assistant_core.chat.embed.fac_page_context import fac_page_section
from frappe_assistant_core.chat.embed.page_context import render_page_context, storable_context
from frappe_assistant_core.tests.test_fac_page_group import _group
from frappe_assistant_core.tests.test_page_app import PageAppTestCase, _shared_page

ROLE = "Sales User"
OTHER_ROLE = "Accounts User"


class TestFacPageSection(PageAppTestCase):
    def setUp(self):
        super().setUp()
        # Production: a System Manager shares and publishes each page for its roles.
        self.page_a = _shared_page(
            roles=(ROLE,),
            title="Production",
            description="Output per line today",
            script="const rows = await frappe.db.get_list('Note', {});",
        )
        self.page_b = _shared_page(roles=(ROLE,), title="Downtime", script="frappe.db.count('ToDo')")
        self.page_c = _shared_page(roles=(OTHER_ROLE,), title="Margins")
        self.viewer = self.desk_user("seller", roles=(ROLE,))

    def test_lists_the_other_pages_the_user_can_open(self):
        _group([self.page_a, self.page_b, self.page_c], title="Plant floor")
        section = fac_page_section(self.page_a, self.viewer)
        self.assertIn(
            f'The user has the FAC Page "Production" ({self.page_a}) open beside the chat.', section
        )
        self.assertIn(f'- "Downtime" ({self.page_b}). Reads: ToDo.', section)
        self.assertNotIn("Margins", section)
        self.assertNotIn(self.page_c, section)

    def test_the_page_itself_carries_its_description_and_reads_in_no_line_of_its_own(self):
        _group([self.page_b, self.page_a], title="Plant floor")
        section = fac_page_section(self.page_b, self.viewer)
        self.assertIn(f'- "Production" ({self.page_a}): Output per line today. Reads: Note.', section)
        self.assertNotIn(f"({self.page_b}):", section)

    def test_a_page_the_user_cannot_open_gives_nothing(self):
        _group([self.page_a, self.page_b])
        outsider = self.desk_user("clerk", roles=(OTHER_ROLE,))
        self.assertEqual(fac_page_section(self.page_a, outsider), "")
        self.assertEqual(fac_page_section("no-such-page", self.viewer), "")
        self.assertEqual(fac_page_section(self.page_a, "Guest"), "")

    def test_a_page_in_two_groups_lists_each_page_once(self):
        first = _group([self.page_a, self.page_b], title="Alpha line")
        second = _group([self.page_a, self.page_b], title="Beta line")
        section = fac_page_section(self.page_a, self.viewer)
        self.assertIn(f'"Alpha line" ({first})', section)
        self.assertIn(f'"Beta line" ({second})', section)
        self.assertEqual(section.count(f"({self.page_b})"), 1)
        self.assertLess(section.index("Alpha line"), section.index("Beta line"))

    def test_a_page_in_no_group_names_only_itself(self):
        self.assertEqual(
            fac_page_section(self.page_a, self.viewer),
            f'The user has the FAC Page "Production" ({self.page_a}) open beside the chat.',
        )

    def test_more_than_twelve_siblings_are_capped(self):
        others = [_shared_page(roles=(ROLE,), title=f"Line {n}") for n in range(14)]
        _group([self.page_a, *others])
        section = fac_page_section(self.page_a, self.viewer)
        self.assertEqual(sum(1 for line in section.splitlines() if line.startswith('- "')), 12)
        self.assertIn("- and 2 more.", section)
        self.assertIn(others[11], section)
        self.assertNotIn(others[12], section)

    def test_render_and_store_round_trip(self):
        _group([self.page_a, self.page_b])
        context = {"type": "fac_page", "name": self.page_a}
        # nosemgrep: frappe-setuser — the chat renders the section as the user who sent the message
        frappe.set_user(self.viewer)
        try:
            rendered = render_page_context(context)
            stored = storable_context(context)
        finally:
            # nosemgrep: frappe-setuser — back to the test's own user
            frappe.set_user("Administrator")
        self.assertTrue(rendered.startswith("\n\n## Page Context\n\n"))
        self.assertIn(f"({self.page_b})", rendered)
        self.assertEqual(
            stored,
            {
                "type": "Page",
                "url": f"/app/fac-pages/{self.page_a}",
                "doctype": "FAC Page",
                "name": self.page_a,
            },
        )
        row = frappe._dict(
            context_type="Page",
            context_doctype="FAC Page",
            context_name=self.page_a,
            context_url=stored["url"],
        )
        # nosemgrep: frappe-setuser — a resumed turn re-renders as the same user
        frappe.set_user(self.viewer)
        try:
            self.assertEqual(_stored_page_addendum(row), rendered)
        finally:
            # nosemgrep: frappe-setuser — back to the test's own user
            frappe.set_user("Administrator")

    def test_a_page_the_sender_cannot_open_is_not_stored(self):
        outsider = self.desk_user("clerk", roles=(OTHER_ROLE,))
        # nosemgrep: frappe-setuser — the message is stored as the user who sent it
        frappe.set_user(outsider)
        try:
            self.assertIsNone(storable_context({"type": "fac_page", "name": self.page_a}))
            self.assertEqual(render_page_context({"type": "fac_page", "name": self.page_a}), "")
        finally:
            # nosemgrep: frappe-setuser — back to the test's own user
            frappe.set_user("Administrator")
