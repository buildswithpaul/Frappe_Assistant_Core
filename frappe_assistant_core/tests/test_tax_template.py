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
A record that names an ERPNext tax template gets the template's tax rows, as it does in Desk.
"""

import unittest

import frappe

from frappe_assistant_core.plugins.core.tools.create_document import DocumentCreate
from frappe_assistant_core.plugins.core.tools.update_document import DocumentUpdate
from frappe_assistant_core.tests.base_test import BaseAssistantTest, item_hsn_fields
from frappe_assistant_core.utils.tax_template import apply_tax_template

TEMPLATE_DOCTYPE = "Purchase Taxes and Charges Template"


@unittest.skipUnless("erpnext" in frappe.get_installed_apps(), "needs ERPNext's tax templates")
class TestTaxTemplate(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        tag = frappe.generate_hash(length=8).upper()
        # A default install leaves this off, which is when the server adds no rows itself.
        frappe.db.set_single_value("Accounts Settings", "add_taxes_from_taxes_and_charges_template", 0)
        self.company = self._insert(
            "Company",
            company_name=f"Tax Co {tag}",
            abbr=f"T{tag}",
            default_currency="JPY",
            country="Japan",
            create_chart_of_accounts_based_on="Standard Template",
            chart_of_accounts="Standard",
        ).name
        self.tax_account = frappe.get_all(
            "Account",
            filters={"company": self.company, "is_group": 0, "root_type": "Liability"},
            pluck="name",
            limit=1,
        )[0]
        frappe.db.set_value("Account", self.tax_account, "account_type", "Tax")
        self.template = self._template(f"Ten {tag}", 10)
        self.other_template = self._template(f"Five {tag}", 5)
        self.supplier = self._insert(
            "Supplier", supplier_name=f"Supplier {tag}", supplier_type="Company"
        ).name
        self.item = self._insert(
            "Item",
            item_code=f"TAX-{tag}",
            item_group=frappe.db.get_value("Item Group", {"is_group": 0}),
            stock_uom="Nos",
            is_stock_item=0,
            **item_hsn_fields(),
        ).name

    def _insert(self, doctype, **values):
        return frappe.get_doc({"doctype": doctype, **values}).insert(ignore_permissions=True)

    def _tax_row(self, rate):
        return {
            "charge_type": "On Net Total",
            "account_head": self.tax_account,
            "description": "Tax",
            "category": "Total",
            "add_deduct_tax": "Add",
            "rate": rate,
        }

    def _template(self, title, rate):
        return self._insert(
            TEMPLATE_DOCTYPE, title=title, company=self.company, taxes=[self._tax_row(rate)]
        ).name

    def _order(self, **values):
        data = {
            "company": self.company,
            "supplier": self.supplier,
            "currency": "JPY",
            "conversion_rate": 1,
            "schedule_date": frappe.utils.add_days(frappe.utils.today(), 7),
            "items": [{"item_code": self.item, "qty": 10, "rate": 100}],
            **values,
        }
        result = DocumentCreate().execute({"doctype": "Purchase Order", "data": data})
        self.assertTrue(result["success"], result)
        return frappe.get_doc("Purchase Order", result["name"])

    def test_a_new_order_carries_its_templates_tax(self):
        order = self._order(taxes_and_charges=self.template)

        self.assertEqual([row.rate for row in order.taxes], [10])
        self.assertEqual(order.grand_total, 1100)

    def test_tax_rows_given_with_the_template_win(self):
        order = self._order(taxes_and_charges=self.template, taxes=[self._tax_row(3)])

        self.assertEqual([row.rate for row in order.taxes], [3])

    def test_a_template_the_user_may_not_read_gives_no_rows(self):
        # An admin limits a buyer to another company's records with a User Permission.
        user = self.make_throwaway_user("buyer", roles=("Purchase User",))
        other_company = frappe.get_all(
            "Company", filters={"name": ["!=", self.company]}, pluck="name", limit=1
        )
        self._insert(
            "User Permission",
            user=user,
            allow="Company",
            for_value=other_company[0],
            apply_to_all_doctypes=0,
            applicable_for=TEMPLATE_DOCTYPE,
        )
        # nosemgrep: frappe-setuser — the template must be refused to the restricted user
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")
        order = frappe.new_doc("Purchase Order")
        order.taxes_and_charges = self.template

        with self.assertRaises(frappe.PermissionError):
            apply_tax_template(order, {"taxes_and_charges": self.template})

        self.assertEqual(order.taxes, [])

    def test_changing_the_template_replaces_the_tax_rows(self):
        order = self._order(taxes_and_charges=self.template)

        result = DocumentUpdate().execute(
            {
                "doctype": "Purchase Order",
                "name": order.name,
                "data": {"taxes_and_charges": self.other_template},
            }
        )

        self.assertTrue(result["success"], result)
        order.reload()
        self.assertEqual([row.rate for row in order.taxes], [5])
        self.assertEqual(order.grand_total, 1050)

    def test_naming_the_same_template_again_keeps_edited_rows(self):
        order = self._order(taxes_and_charges=self.template)
        order.taxes[0].rate = 7
        order.save()

        DocumentUpdate().execute(
            {
                "doctype": "Purchase Order",
                "name": order.name,
                "data": {"taxes_and_charges": self.template},
            }
        )

        order.reload()
        self.assertEqual([row.rate for row in order.taxes], [7])
