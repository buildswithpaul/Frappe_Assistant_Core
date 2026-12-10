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

from unittest.mock import patch

import frappe

from frappe_assistant_core.plugins.core.tools.create_document import DocumentCreate
from frappe_assistant_core.plugins.core.tools.update_document import DocumentUpdate
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.page_access import (
    access_gaps,
    access_notice_lines,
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
        # Custom DocPerm defaults read to 1; the manager saves every box as it is ticked.
        perm.update(
            {ptype: int(ptype in ptypes) for ptype in ("select", "read", "write", "create", "delete")}
        )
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

    def test_fac_list_reads_its_doctype_like_db_get_list(self):
        calls = page_calls(
            "const so = await fac.list('Sales Order', {fields: ['name'], limit: 201});\n"
            'const lines = await fac.list("Note Seen By", {parent_doctype: "Note"});\n'
            "const any = await fac.list(kind, {});"
        )
        self.assertEqual(calls["reads"], {"Sales Order", "Note Seen By"})
        self.assertEqual(calls["full_reads"], set())
        self.assertEqual(calls["parents"], {"Note Seen By": {"Note"}})
        self.assertEqual(calls["unchecked"], ["fac.list(kind"])
        self.assertEqual(page_calls("my.fac.list('Bin', {})")["reads"], set())

    def test_non_literal_doctype_is_unchecked(self):
        calls = page_calls("const rows = await frappe.db.get_list(dt, {});")
        self.assertEqual(calls["reads"], set())
        self.assertEqual(calls["unchecked"], ["frappe.db.get_list(dt"])

    def test_template_literal_with_a_placeholder_is_unchecked(self):
        calls = page_calls("frappe.db.get_list(`${kind} Entry`, {})")
        self.assertEqual(calls["reads"], set())
        self.assertEqual(len(calls["unchecked"]), 1)

    def test_a_call_reads_its_own_method_not_the_next_calls(self):
        calls = page_calls(
            "frappe.call('my_app.api.board', {}).then((r) => r);"
            "frappe.call({method: 'frappe.client.delete', args: {doctype: 'User'}});"
        )
        self.assertEqual(calls["writes"], {"User": {"delete"}})
        self.assertEqual(calls["unchecked"], ["my_app.api.board"])

    def test_an_insert_takes_its_doctype_from_its_own_call(self):
        calls = page_calls(
            "frappe.db.insert({...row});"
            "frappe.call({method: 'frappe.client.get_list', args: {doctype: 'Task'}});"
        )
        self.assertEqual(calls["writes"], {})
        self.assertEqual(calls["reads"], {"Task"})
        self.assertEqual(calls["unchecked"], ["frappe.db.insert"])

    def test_a_key_ending_in_doctype_is_not_the_doctype(self):
        calls = page_calls(
            "frappe.call({method: 'frappe.client.get_list',"
            " args: {doctype: dt, filters: {reference_doctype: 'Sales Invoice'}}});"
        )
        self.assertEqual(calls["reads"], set())
        self.assertEqual(calls["unchecked"], ["frappe.client.get_list"])

    def test_non_literal_writes_are_unchecked_and_single_values_are_reads(self):
        calls = page_calls(
            "frappe.db.set_value(dt, n, 'status', 'Open'); frappe.db.delete_doc(dt, n);"
            "frappe.db.get_single_value('System Settings', 'country');"
        )
        self.assertEqual(calls["reads"], {"System Settings"})
        self.assertEqual(calls["writes"], {})
        self.assertEqual(len(calls["unchecked"]), 2)

    def test_a_call_on_another_object_is_not_desks_frappe(self):
        self.assertEqual(page_calls("foo.frappe.db.get_list('Bin', {})")["reads"], set())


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

    def test_fac_list_is_checked_against_the_shared_roles(self):
        gaps = access_gaps("fac.list('Note', {})", [VIEWER, READER])
        self.assertTrue(gaps["by_role"])
        self.assertEqual(
            gaps,
            access_gaps("frappe.db.get_list('Note', {})", [VIEWER, READER]),
        )

    def test_child_table_listed_directly_fails_for_everyone(self):
        gaps = access_gaps("frappe.db.get_list('Has Role', {})", [READER])
        self.assertEqual(gaps["everyone"], [{"doctype": "Has Role", "reason": "child_table"}])
        self.assertEqual(gaps["by_role"], [])

    def test_unknown_doctype_is_reported_not_raised(self):
        gaps = access_gaps("frappe.db.get_list('Nope Probe Doctype', {})", [READER])
        self.assertEqual(gaps["everyone"], [{"doctype": "Nope Probe Doctype", "reason": "missing"}])

    def test_a_child_table_read_through_its_parent_checks_the_parent(self):
        script = "frappe.db.get_list('Note Seen By', {parent_doctype: 'Note', fields: ['user']})"
        gaps = access_gaps(script, [VIEWER, READER])
        self.assertEqual(gaps["everyone"], [])
        self.assertEqual(gaps["by_role"], [{"role": VIEWER, "doctype": "Note", "ptype": "read"}])

    def test_a_child_table_read_through_an_unknown_parent_is_unchecked(self):
        gaps = access_gaps("frappe.db.get_list('Note Seen By', {parent_doctype: p})", [READER])
        self.assertEqual(gaps["everyone"], [])
        self.assertEqual(len(gaps["unchecked"]), 1)

    def test_select_is_enough_to_list_but_not_to_read_a_value(self):
        _custom_perms("Note", [(VIEWER, ("select",))])
        self.assertEqual(access_gaps("frappe.db.get_list('Note', {})", [VIEWER])["by_role"], [])
        self.assertEqual(
            access_gaps("frappe.db.get_value('Note', n, 'title')", [VIEWER])["by_role"],
            [{"role": VIEWER, "doctype": "Note", "ptype": "read"}],
        )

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

    def test_a_check_that_fails_never_stops_the_page(self):
        # Production reaches this when Frappe's permission API differs from the one this was
        # written against, as get_perms_for's arguments do between v15 and v16.
        page = self._page()
        with patch(
            "frappe_assistant_core.utils.page_access.access_gaps", autospec=True, side_effect=TypeError
        ):
            self.assertIsNone(page_access_gaps(page))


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


class TestAccessNoticeLines(BaseAssistantTest):
    # A tracker shared with four roles read seven doctypes and the Desk notice grew to fifteen
    # sentences, one per role and doctype; the page owner reads one line per role instead.
    def test_one_line_per_role_and_kind_of_gap(self):
        gaps = {
            "everyone": [{"doctype": "Work Order Item", "reason": "child_table"}],
            "by_role": [
                {"role": "Sales User", "doctype": "Job Card", "ptype": "read"},
                {"role": "Stock User", "doctype": "Job Card", "ptype": "read"},
                {"role": "Sales User", "doctype": "Work Order", "ptype": "read"},
                {"role": "Sales User", "doctype": "Purchase Order", "ptype": "read"},
                {"role": "Sales User", "doctype": "ToDo", "ptype": "create"},
            ],
            "unchecked": ["my_app.api.board"],
        }
        self.assertEqual(
            access_notice_lines(gaps),
            [
                CHILD_TABLE_SENTENCE,
                "Sales User can't read Job Card, Purchase Order or Work Order.",
                "Sales User can't create ToDo records.",
                "Stock User can't read Job Card.",
                "Not checked: my_app.api.board.",
            ],
        )

    def test_no_gaps_no_lines(self):
        self.assertEqual(access_notice_lines({"everyone": [], "by_role": [], "unchecked": []}), [])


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
