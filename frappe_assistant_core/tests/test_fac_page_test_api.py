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

"""A page test reads as the tested user, never writes, and leaves the caller's session alone."""

from unittest.mock import patch

import frappe

from frappe_assistant_core.api.fac_page_test import page, read, write
from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import PERSONAL
from frappe_assistant_core.tests.base_test import NO_RIGHTS_ROLE, BaseAssistantTest
from frappe_assistant_core.utils import page_test_session
from frappe_assistant_core.utils.page_test_session import discard, mint, requests

DOCTYPE = "FAC Test Page Test Doc"
ROW_DOCTYPE = "FAC Test Page Test Row"
READER_ROLE = "FAC Test Page Reader"
WRITER_ROLE = "FAC Test Page Writer"
READER = "reader@example.invalid"
WRITER = "writer@example.invalid"
NOBODY = "nobody@example.invalid"
SIDE_EFFECT_DOCTYPES = ("Version", "Comment", "Email Queue", "View Log")


def _create_doctype() -> None:
    # A page reads and writes a site doctype like this one, which an administrator builds in Desk.
    for role in (READER_ROLE, WRITER_ROLE):
        if not frappe.db.exists("Role", role):
            frappe.get_doc({"doctype": "Role", "role_name": role, "desk_access": 1}).insert(
                ignore_permissions=True
            )
    if not frappe.db.exists("DocType", ROW_DOCTYPE):
        frappe.get_doc(
            {
                "doctype": "DocType",
                "name": ROW_DOCTYPE,
                "module": "Custom",
                "custom": 1,
                "istable": 1,
                "fields": [{"fieldname": "note", "label": "Note", "fieldtype": "Data"}],
            }
        ).insert(ignore_permissions=True)
    if not frappe.db.exists("DocType", DOCTYPE):
        frappe.get_doc(
            {
                "doctype": "DocType",
                "name": DOCTYPE,
                "module": "Custom",
                "custom": 1,
                "track_changes": 1,
                "track_views": 1,
                "fields": [
                    {"fieldname": "status", "label": "Status", "fieldtype": "Data"},
                    {"fieldname": "approved_by", "label": "Approved By", "fieldtype": "Data", "permlevel": 1},
                    {"fieldname": "rows", "label": "Rows", "fieldtype": "Table", "options": ROW_DOCTYPE},
                ],
                "permissions": [
                    {"role": "System Manager", "read": 1, "write": 1, "create": 1, "delete": 1},
                    # DocPerm defaults write, create and delete to 1, so a reader says 0 for each.
                    {"role": READER_ROLE, "read": 1, "write": 0, "create": 0, "delete": 0},
                    {"role": WRITER_ROLE, "read": 1, "write": 1, "create": 1, "delete": 0},
                    {"role": "System Manager", "permlevel": 1, "read": 1, "write": 1},
                ],
            }
        ).insert(ignore_permissions=True)
    frappe.db.commit()  # nosemgrep: frappe-manual-commit — DDL commits; the roles go with the table


def _drop_doctype() -> None:
    deleted = (
        ("DocType", DOCTYPE),
        ("DocType", ROW_DOCTYPE),
        ("Role", READER_ROLE),
        ("Role", WRITER_ROLE),
    )
    for doctype, name in deleted:
        frappe.delete_doc(doctype, name, force=True, ignore_permissions=True, delete_permanently=True)
    # delete_doc leaves a "Deleted" feed comment for each record; the test leaves no row behind.
    frappe.db.delete(
        "Comment",
        {"comment_type": "Deleted", "subject": ("in", [f"{doctype} {name}" for doctype, name in deleted])},
    )
    frappe.db.commit()  # nosemgrep: frappe-manual-commit — dropping a table commits; the roles go with it


def _insert_user(email: str, role: str) -> None:
    frappe.get_doc(
        {
            "doctype": "User",
            "email": email,
            "first_name": email.split("@")[0],
            "enabled": 1,
            "send_welcome_email": 0,
            "roles": [{"role": role}],
        }
    ).insert(ignore_permissions=True)


def _rows(result) -> list:
    return result["values"] if "values" in result else result


class TestFacPageTestApi(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        # Creating a DocType runs DDL, which commits, so it cannot live in the rolled-back
        # transaction. The cleanup is registered first so it runs last, after the rollback, and
        # also when the creation itself fails.
        cls.addClassCleanup(_drop_doctype)
        _create_doctype()
        super().setUpClass()

        if not frappe.db.exists("Role", NO_RIGHTS_ROLE):
            frappe.get_doc({"doctype": "Role", "role_name": NO_RIGHTS_ROLE, "desk_access": 1}).insert(
                ignore_permissions=True
            )
        _insert_user(READER, READER_ROLE)
        _insert_user(WRITER, WRITER_ROLE)
        _insert_user(NOBODY, NO_RIGHTS_ROLE)
        cls.record_name = (
            frappe.get_doc({"doctype": DOCTYPE, "status": "Open", "rows": [{"note": "first"}]})
            .insert(ignore_permissions=True)
            .name
        )

    def token_for(self, user: str, page_name: str = "Some Page") -> str:
        token = mint(user, page_name)
        self.addCleanup(discard, token)
        return token

    def set_value_args(self) -> dict:
        return {"doctype": DOCTYPE, "name": self.record_name, "fieldname": {"status": "Fixed"}}

    def test_read_runs_as_the_user(self):
        token = self.token_for(NOBODY)

        with self.assertRaises(frappe.PermissionError):
            read(token, "frappe.client.get_list", {"doctype": DOCTYPE})

        self.assertEqual(
            [(entry["method"], entry["outcome"]) for entry in requests(token)],
            [("frappe.client.get_list", "refused")],
        )

    def test_a_reportview_read_gets_its_args(self):
        # Production: reportview.get reads form_dict, which a live GET fills and set_user empties.
        result = read(
            self.token_for(READER),
            "frappe.desk.reportview.get",
            {"doctype": DOCTYPE, "fields": ["name"], "limit_page_length": 5},
        )

        self.assertIn(
            self.record_name, [row[0] if isinstance(row, list) else row["name"] for row in _rows(result)]
        )

    def test_read_leaves_the_caller_session_alone(self):
        local = frappe.local
        saved = (local.session.user, local.session.sid, local.session.data, local.form_dict)
        self.addCleanup(self.restore_session, saved)
        # A real Desk request carries a sid, session data and a form_dict; set_user wipes all three.
        local.session.sid = "real-sid"
        local.session.data = frappe._dict(csrf_token="t")
        local.form_dict = frappe._dict(cmd="x")

        rows = read(
            self.token_for(READER), "frappe.client.get_list", {"doctype": DOCTYPE, "fields": ["name"]}
        )
        with self.assertRaises(frappe.PermissionError):
            read(self.token_for(NOBODY), "frappe.client.get_list", {"doctype": DOCTYPE})

        self.assertIn(self.record_name, [row["name"] for row in rows])
        self.assertEqual(frappe.session.user, saved[0])
        self.assertEqual(local.session.sid, "real-sid")
        self.assertEqual(local.session.data, frappe._dict(csrf_token="t"))
        self.assertEqual(local.form_dict, frappe._dict(cmd="x"))

    @staticmethod
    def restore_session(saved: tuple) -> None:
        frappe.local.session.user, frappe.local.session.sid, frappe.local.session.data = saved[:3]
        frappe.local.form_dict = saved[3]

    def test_read_outside_the_list_is_refused(self):
        with self.assertRaises(frappe.PermissionError):
            read(self.token_for(WRITER), "frappe.client.insert", {"doc": {"doctype": DOCTYPE}})

        self.assertFalse(frappe.db.exists(DOCTYPE, {"name": ("!=", self.record_name)}))

    def test_a_read_leaves_no_row_behind(self):
        views = frappe.db.count("View Log")

        read(
            self.token_for(READER),
            "frappe.desk.form.load.getdoc",
            {"doctype": DOCTYPE, "name": self.record_name},
        )

        self.assertEqual(frappe.response.docs[-1].name, self.record_name)
        self.assertEqual(frappe.db.count("View Log"), views)

    def test_write_saves_nothing(self):
        token = self.token_for(WRITER)
        before = frappe.db.get_value(DOCTYPE, self.record_name, ["status", "modified"], as_dict=True)
        counts = {doctype: frappe.db.count(doctype) for doctype in SIDE_EFFECT_DOCTYPES}

        reply = write(token, "frappe.client.set_value", self.set_value_args())

        after = frappe.db.get_value(DOCTYPE, self.record_name, ["status", "modified"], as_dict=True)
        self.assertEqual(after, before)
        self.assertEqual({doctype: frappe.db.count(doctype) for doctype in SIDE_EFFECT_DOCTYPES}, counts)
        self.assertEqual(reply["status"], "Fixed")
        self.assertEqual(requests(token)[-1]["outcome"], "would_save")

    def test_a_saved_full_record_would_save(self):
        token = self.token_for(WRITER)
        before = frappe.db.get_value(DOCTYPE, self.record_name, ["status", "modified"], as_dict=True)
        # A page saves what it read: the whole record, its child rows and the client's __ keys.
        doc = {
            **frappe.get_doc(DOCTYPE, self.record_name).as_dict(),
            "status": "Fixed",
            "__unsaved": 1,
            "__last_sync_on": "2026-12-07T10:00:00.000Z",
        }

        reply = write(token, "frappe.client.save", {"doc": doc})

        self.assertEqual(requests(token)[-1]["outcome"], "would_save")
        self.assertEqual(reply["status"], "Fixed")
        self.assertEqual(
            frappe.db.get_value(DOCTYPE, self.record_name, ["status", "modified"], as_dict=True), before
        )

    def test_set_value_on_a_standard_field_is_refused(self):
        token = self.token_for(WRITER)
        args = {"doctype": DOCTYPE, "name": self.record_name, "fieldname": "owner", "value": WRITER}

        with self.assertRaises(frappe.PermissionError) as raised:
            write(token, "frappe.client.set_value", args)

        self.assertIn("Cannot edit standard fields", str(raised.exception))
        self.assertEqual(requests(token)[-1]["outcome"], "refused")

    def test_a_test_that_ends_mid_read_keeps_the_reads_outcome(self):
        reader, nobody = self.token_for(READER), self.token_for(NOBODY)
        # Production reaches this when the 120 s run out while a slow read is running: the endpoint's
        # own check passed, the log's check after the read fails.
        ended = patch.object(page_test_session, "load", autospec=True, side_effect=page_test_session._ended())

        with ended:
            rows = read(reader, "frappe.client.get_list", {"doctype": DOCTYPE, "fields": ["name"]})
            with self.assertRaises(frappe.PermissionError) as refused:
                read(nobody, "frappe.client.get_list", {"doctype": DOCTYPE})

        self.assertIn(self.record_name, [row["name"] for row in rows])
        self.assertNotEqual(str(refused.exception), str(page_test_session._ended()))

    def test_write_refused_for_a_reader(self):
        token = self.token_for(READER)

        with self.assertRaises(frappe.PermissionError):
            write(token, "frappe.client.set_value", self.set_value_args())

        self.assertEqual(requests(token)[-1]["outcome"], "refused")
        self.assertEqual(frappe.db.get_value(DOCTYPE, self.record_name, "status"), "Open")

    def test_a_field_above_the_users_level_is_refused(self):
        token = self.token_for(WRITER)
        args = {**self.set_value_args(), "fieldname": {"approved_by": WRITER}}

        with self.assertRaises(frappe.PermissionError):
            write(token, "frappe.client.set_value", args)

        self.assertEqual(requests(token)[-1]["outcome"], "refused")

    def test_insert_gets_a_test_name(self):
        count = frappe.db.count(DOCTYPE)

        reply = write(
            self.token_for(WRITER), "frappe.client.insert", {"doc": {"doctype": DOCTYPE, "status": "Open"}}
        )

        self.assertTrue(reply["name"].startswith("test-"))
        self.assertEqual(frappe.db.count(DOCTYPE), count)

    def test_other_method_is_not_run(self):
        token = self.token_for(WRITER)

        self.assertIsNone(write(token, "my_app.api.do_thing", {}))
        self.assertEqual(
            requests(token)[-1], {"step": 0, "method": "my_app.api.do_thing", "outcome": "not_run"}
        )

    def test_log_entries_carry_the_step(self):
        token = self.token_for(READER)

        read(token, "frappe.client.get_list", {"doctype": DOCTYPE}, step=2)

        self.assertEqual(requests(token)[-1]["step"], 2)

    def test_page_serves_a_drafts_script(self):
        # FACO tests the draft before the go-live card publishes it.
        script = "root_element.dataset.ready = '1';"
        name = self.insert_page(visibility="Shared", published=0, script=script)

        self.assertEqual(page(self.token_for(READER, name))["script"], script)

    def test_a_personal_page_is_refused(self):
        name = self.insert_page(visibility=PERSONAL, published=0, script="")

        with self.assertRaises(frappe.PermissionError):
            page(self.token_for(READER, name))

    def test_a_caller_who_is_not_a_system_manager_is_refused(self):
        # Production reaches this when the caller loses System Manager while their test runs: the
        # token is theirs, but they may no longer test.
        frappe.local.session.user = WRITER
        self.addCleanup(setattr, frappe.local.session, "user", "Administrator")
        token = self.token_for(READER)

        with self.assertRaises(frappe.PermissionError):
            read(token, "frappe.client.get_list", {"doctype": DOCTYPE})

    @staticmethod
    def insert_page(**fields) -> str:
        doc = frappe.get_doc(
            {
                "doctype": "FAC Page",
                "title": "Breakdowns",
                "slug": f"test-page-{frappe.generate_hash(length=8).lower()}",
                "html": "<div>Board</div>",
                "style": "",
                "roles": [{"role": READER_ROLE}],
                **fields,
            }
        )
        doc.insert(ignore_permissions=True)
        return doc.name
