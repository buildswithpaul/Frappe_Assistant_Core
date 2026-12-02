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

    def test_party_and_total_are_identifying_and_total_is_formatted(self):
        # A Sales Order is built field by field: a submittable transaction needs items and
        # taxes to insert, and the preview only reads what is stored.
        meta = frappe.get_meta("Sales Invoice")
        self.assertTrue(meta.has_field("customer") and meta.has_field("grand_total"))
        doc = frappe.new_doc("Sales Invoice")
        doc.customer = self.customer.name
        doc.grand_total = 1234.5
        doc.status = "Draft"
        doc.name = "SINV-PREVIEW"
        doc.db_insert()
        self.addCleanup(frappe.db.delete, "Sales Invoice", {"name": "SINV-PREVIEW"})

        result = record_preview("Sales Invoice", "SINV-PREVIEW")

        self.assertEqual(result["status"], "Draft")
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
        self._set_customer_property("territory", "permlevel", "1", "Int")
        user = self.make_throwaway_user("sales", roles=("Sales User",))
        self._act_as(user)

        result = record_preview("Customer", self.customer.name, ["territory", "customer_type"])

        self.assertNotIn("territory", result["values"])
        self.assertEqual(result["values"]["customer_type"], "Company")

    def _set_customer_property(self, fieldname: str, prop: str, value: str, property_type: str) -> None:
        # An administrator changes a field in Customize Form, which stores this Property Setter.
        frappe.make_property_setter(
            {
                "doctype": "Customer",
                "doc_type": "Customer",
                "fieldname": fieldname,
                "property": prop,
                "value": value,
                "property_type": property_type,
            }
        )
        frappe.clear_cache(doctype="Customer")
        self.addCleanup(self._remove_customer_property, fieldname, prop)

    @staticmethod
    def _remove_customer_property(fieldname: str, prop: str) -> None:
        frappe.db.delete(
            "Property Setter", {"doc_type": "Customer", "field_name": fieldname, "property": prop}
        )
        frappe.clear_cache(doctype="Customer")

    def test_masked_field_comes_back_masked(self):
        if not hasattr(frappe.get_meta("Customer"), "get_masked_fields"):
            self.skipTest("This Frappe has no field masking")
        # An administrator ticks Mask on the field in Customize Form; a role without mask access
        # at the field's permlevel (Sales User has none) then reads it masked.
        self._set_customer_property("customer_type", "mask", "1", "Check")
        self._act_as(self.make_throwaway_user("sales", roles=("Sales User",)))

        result = record_preview("Customer", self.customer.name, ["customer_type"])

        self.assertNotEqual(result["values"]["customer_type"], "Company")

    def test_title_field_above_the_users_permlevel_falls_back_to_the_name(self):
        # Customize Form raises the title field's permission level; the user cannot read it.
        # The customer is named by series so its name differs from its customer_name.
        self.name_customers_by("Naming Series")
        customer = frappe.get_doc(
            {"doctype": "Customer", "customer_name": f"Titled Co {frappe.generate_hash(length=6)}"}
        ).insert()
        self.assertNotEqual(customer.name, customer.customer_name)
        self._set_customer_property("customer_name", "permlevel", "1", "Int")
        self._act_as(self.make_throwaway_user("sales", roles=("Sales User",)))

        result = record_preview("Customer", customer.name)

        self.assertEqual(result["title"], customer.name)

    def test_user_permission_on_another_record_refuses_this_one(self):
        # An administrator adds a User Permission in Desk; the user keeps doctype read but only
        # on the permitted Customer, so the document-level check is what stops them.
        other = frappe.get_doc(
            {"doctype": "Customer", "customer_name": f"Other Co {frappe.generate_hash(length=6)}"}
        ).insert()
        user = self.make_throwaway_user("sales", roles=("Sales User",))
        frappe.get_doc(
            {"doctype": "User Permission", "user": user, "allow": "Customer", "for_value": other.name}
        ).insert(ignore_permissions=True)
        self._act_as(user)

        with self.assertRaises(frappe.PermissionError):
            record_preview("Customer", self.customer.name)

    def test_missing_record_raises_does_not_exist(self):
        with self.assertRaises(frappe.DoesNotExistError):
            record_preview("Customer", "No Such Customer")
