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

"""list_documents rows when a child table is joined (#492), against the real database.

A filter on a child-table field joins the child table, so a record with several matching child
rows came back once per row even when only its own fields were asked for. When child-table
fields are asked for, a row per child row is the point, and has_more must follow those rows.
"""

import frappe

from frappe_assistant_core.plugins.core.tools.list_documents import DocumentList
from frappe_assistant_core.tests.base_test import BaseAssistantTest

PREFIX = "_Test 492 Rows"


class TestListDocumentsChildTableRows(BaseAssistantTest):
    @classmethod
    def setUpClass(cls):
        # Class-level: IntegrationTestCase rolls back once per class, not per test.
        super().setUpClass()
        # Blocking several modules on one profile gives it several matching child rows, as a
        # site administrator gets in the Module Profile form.
        for suffix, modules in (("Two", ["Website", "Core"]), ("One", ["Website"])):
            frappe.get_doc(
                {
                    "doctype": "Module Profile",
                    "module_profile_name": f"{PREFIX} {suffix}",
                    "block_modules": [{"module": module} for module in modules],
                }
            ).insert()

    def list_profiles(self, **arguments):
        filters = {
            "module_profile_name": ["like", f"{PREFIX}%"],
            "block_modules.module": ["in", ["Website", "Core"]],
        }
        result = DocumentList().execute({"doctype": "Module Profile", "filters": filters, **arguments})
        self.assertTrue(result.get("success"), result)
        return result

    def test_child_table_filter_lists_each_record_once(self):
        result = self.list_profiles()

        names = [row["name"] for row in result["data"]]
        self.assertCountEqual(names, [f"{PREFIX} One", f"{PREFIX} Two"])
        self.assertEqual(result["count"], 2)
        self.assertFalse(result["has_more"])

    def test_child_table_fields_give_a_row_per_child_row(self):
        result = self.list_profiles(fields=["name", "block_modules.module"])

        rows = sorted((row["name"], row["module"]) for row in result["data"])
        self.assertEqual(
            rows,
            [(f"{PREFIX} One", "Website"), (f"{PREFIX} Two", "Core"), (f"{PREFIX} Two", "Website")],
        )

    def test_has_more_follows_child_rows_cut_by_the_limit(self):
        first = self.list_profiles(fields=["name", "block_modules.module"], limit=2)
        self.assertEqual(first["count"], 2)
        self.assertTrue(first["has_more"], first)
        self.assertEqual(first["next_offset"], 2)

        last = self.list_profiles(fields=["name", "block_modules.module"], limit=2, offset=2)
        self.assertEqual(last["count"], 1)
        self.assertFalse(last["has_more"], last)
