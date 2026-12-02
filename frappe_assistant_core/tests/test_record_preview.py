# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""The record preview endpoint behind the delete and update approval cards."""

import json

import frappe

from frappe_assistant_core.chat.api.record_preview import record_preview
from frappe_assistant_core.tests.base_test import BaseAssistantTest


class TestRecordPreview(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.customer = frappe.get_doc(
            {
                "doctype": "Customer",
                "customer_name": f"Preview Co {frappe.generate_hash(length=6)}",
                "customer_type": "Company",
                "territory": "All Territories",
            }
        ).insert()

    def _act_as(self, user: str) -> None:
        # nosemgrep: frappe-setuser — the preview must be computed as the restricted user
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")

    def test_readable_record_returns_title_status_and_identifying_values(self):
        result = record_preview("Customer", self.customer.name)

        self.assertEqual(result["doctype_label"], "Customer")
        self.assertEqual(result["title"], self.customer.customer_name)
        self.assertEqual(result["docstatus"], 0)
        self.assertEqual(result["values"], {})
        self.assertLessEqual(len(result["identifying"]), 3)

    def test_party_and_total_are_identifying_and_total_is_formatted(self):
        # A Sales Order is built field by field: a submittable transaction needs items and
        # taxes to insert, and the preview only reads what is stored.
        meta = frappe.get_meta("Sales Invoice")
        self.assertTrue(meta.has_field("customer") and meta.has_field("grand_total"))
        doc = frappe.new_doc("Sales Invoice")
        doc.customer = self.customer.name
        doc.grand_total = 1234.5
        doc.name = "SINV-PREVIEW"
        doc.db_insert()
        self.addCleanup(frappe.db.delete, "Sales Invoice", {"name": "SINV-PREVIEW"})

        result = record_preview("Sales Invoice", "SINV-PREVIEW")

        labels = [row["label"] for row in result["identifying"]]
        self.assertEqual(labels, ["Customer", "Grand Total"])
        self.assertEqual(result["identifying"][0]["value"], self.customer.name)
        self.assertIn("1,234.50", result["identifying"][1]["value"])

    def test_requested_fields_come_back_and_unknown_ones_are_ignored(self):
        result = record_preview("Customer", self.customer.name, ["customer_type", "no_such_field"])

        self.assertEqual(result["values"], {"customer_type": "Company"})

    def test_fields_arrive_as_a_json_string_from_a_get_query(self):
        result = record_preview("Customer", self.customer.name, json.dumps(["territory"]))

        self.assertEqual(result["values"], {"territory": "All Territories"})

    def test_password_fields_are_never_returned(self):
        result = record_preview("User", "Administrator", ["new_password", "first_name"])

        self.assertNotIn("new_password", result["values"])
        self.assertIn("first_name", result["values"])

    def test_user_without_read_permission_is_refused(self):
        self._act_as(self.make_desk_user("noread"))

        with self.assertRaises(frappe.PermissionError):
            record_preview("Customer", self.customer.name)

    def test_missing_and_forbidden_records_look_the_same_without_doctype_read(self):
        self._act_as(self.make_desk_user("noread"))

        with self.assertRaises(frappe.PermissionError):
            record_preview("Customer", "No Such Customer")

    def test_field_above_the_users_permlevel_is_omitted(self):
        # An administrator raises a field's permission level in Customize Form, which stores this
        # Property Setter; a user whose role has no rule at that level then cannot read the field.
        frappe.make_property_setter(
            {
                "doctype": "Customer",
                "doc_type": "Customer",
                "fieldname": "territory",
                "property": "permlevel",
                "value": "1",
                "property_type": "Int",
            }
        )
        frappe.clear_cache(doctype="Customer")
        self.addCleanup(frappe.clear_cache, doctype="Customer")
        user = self.make_throwaway_user("sales", roles=("Sales User",))
        self._act_as(user)

        result = record_preview("Customer", self.customer.name, ["territory", "customer_type"])

        self.assertNotIn("territory", result["values"])
        self.assertEqual(result["values"]["customer_type"], "Company")

    def test_missing_record_raises_does_not_exist(self):
        with self.assertRaises(frappe.DoesNotExistError):
            record_preview("Customer", "No Such Customer")
