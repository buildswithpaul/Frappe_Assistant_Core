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

"""What a shared FAC Page's roles cannot read or write, found from its script."""

import frappe

from frappe_assistant_core.plugins.core.tools.create_document import DocumentCreate
from frappe_assistant_core.plugins.core.tools.update_document import DocumentUpdate
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.page_access import (
    access_gaps,
    access_sentences,
    page_access_gaps,
    page_calls,
)

VIEWER = "FAC Probe Viewer"
CHILD_TABLE_SENTENCE = (
    "No one can list Work Order Item directly (it is a child table), so that part of the "
    "page stays empty for everyone; read it through its parent."
)
READER = "FAC Probe Reader"


def _role(name: str) -> None:
    if not frappe.db.exists("Role", name):
        frappe.get_doc({"doctype": "Role", "role_name": name, "desk_access": 1}).insert(
            ignore_permissions=True
        )


def _custom_perms(doctype: str, rows: list) -> None:
    """Replace a doctype's permissions, as saving it in the Role Permissions Manager does."""
    for role, ptypes in rows:
        perm = {"doctype": "Custom DocPerm", "parent": doctype, "role": role, "permlevel": 0}
        perm.update({ptype: 1 for ptype in ptypes})
        frappe.get_doc(perm).insert(ignore_permissions=True)


class TestPageCalls(BaseAssistantTest):
    def test_reads_doctypes_named_in_db_calls(self):
        calls = page_calls(
            "const a = await frappe.db.get_list('Work Order', {});\n"
            "frappe.db.get_value(\"Job Card\", n, 'status'); frappe.db.count(`Bin`);"
        )
        self.assertEqual(calls["reads"], {"Work Order", "Job Card", "Bin"})

    def test_writes_and_client_calls(self):
        calls = page_calls(
            "frappe.db.insert({doctype: 'ToDo', description: d});"
            "frappe.db.set_value('Task', n, 'status', 'Open');"
            "frappe.call({method: 'frappe.client.get_list', args: {doctype: 'Project'}});"
            "frappe.call('my_app.api.board');"
        )
        self.assertEqual(calls["writes"], {"ToDo": {"create"}, "Task": {"write"}})
        self.assertIn("Project", calls["reads"])
        self.assertEqual(calls["unchecked"], ["my_app.api.board"])

    def test_non_literal_doctype_is_unchecked(self):
        calls = page_calls("const rows = await frappe.db.get_list(dt, {});")
        self.assertEqual(calls["reads"], set())
        self.assertEqual(calls["unchecked"], ["frappe.db.get_list(dt"])

    def test_template_literal_with_a_placeholder_is_unchecked(self):
        calls = page_calls("frappe.db.get_list(`${kind} Entry`, {})")
        self.assertEqual(calls["reads"], set())
        self.assertEqual(len(calls["unchecked"]), 1)


class TestAccessGaps(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        _role(VIEWER)
        _role(READER)
        # Note ships readable by every desk user; these rows replace that, as Frappe does.
        _custom_perms("Note", [("System Manager", ("read", "write", "create")), (READER, ("read",))])

    def test_role_without_read_is_a_gap_once_custom_perms_replace_the_stock_ones(self):
        gaps = access_gaps("frappe.db.get_list('Note', {})", [VIEWER, READER])
        self.assertEqual(gaps["by_role"], [{"role": VIEWER, "doctype": "Note", "ptype": "read"}])
        self.assertEqual(gaps["everyone"], [])

    def test_a_write_the_role_cannot_make_is_a_gap(self):
        gaps = access_gaps("frappe.db.insert({doctype: 'Note', title: t})", [READER])
        self.assertEqual(gaps["by_role"], [{"role": READER, "doctype": "Note", "ptype": "create"}])

    def test_a_permission_given_to_all_covers_every_role(self):
        _custom_perms("ToDo", [("All", ("read",))])
        self.assertEqual(access_gaps("frappe.db.get_list('ToDo', {})", [VIEWER])["by_role"], [])

    def test_a_permission_given_to_desk_user_covers_every_role(self):
        _custom_perms("Contact", [("Desk User", ("read",))])
        self.assertEqual(access_gaps("frappe.db.get_list('Contact', {})", [VIEWER])["by_role"], [])

    def test_child_table_listed_directly_fails_for_everyone(self):
        gaps = access_gaps("frappe.db.get_list('Has Role', {})", [READER])
        self.assertEqual(gaps["everyone"], [{"doctype": "Has Role", "reason": "child_table"}])
        self.assertEqual(gaps["by_role"], [])

    def test_unknown_doctype_is_reported_not_raised(self):
        gaps = access_gaps("frappe.db.get_list('Nope Probe Doctype', {})", [READER])
        self.assertEqual(gaps["everyone"], [{"doctype": "Nope Probe Doctype", "reason": "missing"}])

    def test_no_roles_means_no_role_gaps(self):
        self.assertEqual(access_gaps("frappe.db.get_list('Note', {})", [])["by_role"], [])


class TestPageAccessGaps(BaseAssistantTest):
    def _page(self, **values):
        _role(VIEWER)
        doc = frappe.get_doc(
            {
                "doctype": "FAC Page",
                "title": "Probe",
                "slug": f"probe-{frappe.generate_hash(length=8).lower()}",
                "visibility": "Shared",
                "published": 1,
                "roles": [{"role": VIEWER}],
                "html": "<div></div>",
                "script": "frappe.db.get_list('Has Role', {})",
                **values,
            }
        )
        doc.insert(ignore_permissions=True)
        return doc

    def test_a_live_shared_page_has_gaps(self):
        self.assertEqual(page_access_gaps(self._page())["everyone"][0]["doctype"], "Has Role")

    def test_a_draft_or_a_personal_page_has_none(self):
        self.assertIsNone(page_access_gaps(self._page(published=0)))
        self.assertIsNone(page_access_gaps(self._page(visibility="Only me", published=0, roles=[])))


class TestAccessSentences(BaseAssistantTest):
    def test_sentence_names_role_and_doctype(self):
        gaps = {
            "everyone": [{"doctype": "Work Order Item", "reason": "child_table"}],
            "by_role": [{"role": "Manufacturing User", "doctype": "Bin", "ptype": "read"}],
            "unchecked": ["my_app.api.board"],
        }
        self.assertEqual(
            access_sentences(gaps),
            [
                CHILD_TABLE_SENTENCE,
                "Manufacturing User can't read Bin, so what the page reads from it stays empty for them.",
                "Not checked: my_app.api.board.",
            ],
        )

    def test_no_gaps_no_sentences(self):
        self.assertEqual(access_sentences({"everyone": [], "by_role": [], "unchecked": []}), [])


class TestPublishResult(BaseAssistantTest):
    """FACO reads who cannot see a page from the create or update result that makes it live."""

    def _data(self, **values):
        _role(VIEWER)
        return {
            "title": "Probe",
            "slug": f"probe-{frappe.generate_hash(length=8).lower()}",
            "visibility": "Shared",
            "roles": [{"role": VIEWER}],
            "html": "<div></div>",
            "script": "frappe.db.get_list('Has Role', {})",
            **values,
        }

    def test_creating_a_live_page_says_who_cannot_see_it(self):
        result = DocumentCreate().execute({"doctype": "FAC Page", "data": self._data(published=1)})
        self.assertTrue(result["success"], result)
        self.assertIn("No one can list Has Role directly", result["access_warning"])
        self.assertEqual(result["access_gaps"]["everyone"][0]["doctype"], "Has Role")

    def test_a_draft_result_says_nothing(self):
        result = DocumentCreate().execute({"doctype": "FAC Page", "data": self._data(published=0)})
        self.assertTrue(result["success"], result)
        self.assertNotIn("access_warning", result)

    def test_publishing_a_draft_says_who_cannot_see_it(self):
        name = DocumentCreate().execute({"doctype": "FAC Page", "data": self._data(published=0)})["name"]
        result = DocumentUpdate().execute({"doctype": "FAC Page", "name": name, "data": {"published": 1}})
        self.assertTrue(result["success"], result)
        self.assertIn("Has Role", result["access_warning"])

    def test_a_live_page_everyone_can_see_says_nothing(self):
        data = self._data(published=1, script="root_element.textContent = 'hi';")
        result = DocumentCreate().execute({"doctype": "FAC Page", "data": data})
        self.assertTrue(result["success"], result)
        self.assertNotIn("access_warning", result)
