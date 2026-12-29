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
FAC runs no code its caller supplies (GHSA-5cj6-r52q-c4gq).

`run_python_code` executed a user's Python on the server behind name filters, and was escaped
twice. It was removed rather than filtered further; these keep it from coming back.
"""

import importlib.util
import json

import frappe

from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.plugin_manager import PluginDiscovery

REMOVED_TOOL = "run_python_code"
REMOVED_MODULES = (
    "plugins.data_science.tools.run_python_code",
    "utils.code_execution_subprocess",
    "utils.sandbox_ast",
    "utils.sandbox_frappe",
    "utils.tool_api",
)


class TestNoCodeExecution(BaseAssistantTest):
    def test_no_plugin_provides_the_tool(self):
        # Every discovered plugin, enabled or not: this is the list the migrate sync uses to
        # decide which FAC Tool Configuration rows an upgraded site keeps.
        plugins = PluginDiscovery().discover_plugins()

        self.assertIn("data_science", plugins)
        for name, info in plugins.items():
            self.assertNotIn(REMOVED_TOOL, info.tools, f"plugin {name}")
            for pack in info.tool_packs:
                self.assertNotIn(REMOVED_TOOL, pack.tools, f"tool pack {pack.id}")

    def test_no_system_skill_is_linked_to_the_tool(self):
        with open(frappe.get_app_path("frappe_assistant_core", "data", "system_skills.json")) as f:
            skills = json.load(f)

        self.assertNotIn(REMOVED_TOOL, {skill.get("linked_tool") for skill in skills})

    def test_the_code_that_ran_the_callers_python_is_gone(self):
        for module in REMOVED_MODULES:
            self.assertIsNone(importlib.util.find_spec(f"frappe_assistant_core.{module}"), module)
