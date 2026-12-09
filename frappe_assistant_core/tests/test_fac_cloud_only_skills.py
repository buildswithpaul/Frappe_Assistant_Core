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
Tests for keeping FACO-only skills away from other MCP clients.

A skill that documents a FAC Cloud-only tool, or one flagged ``fac_cloud_only`` in
system_skills.json, describes something only FACO can do: a chat fence only FAC Chat renders, a
FAC Page, a tool Claude Desktop is never offered. The callers are told apart the way the tool
filter tells them apart, by the OAuth client their bearer token belongs to, using real rows.
"""

import json

import frappe

from frappe_assistant_core.api.handlers.resources import handle_resources_list, handle_resources_read
from frappe_assistant_core.mcp import skills
from frappe_assistant_core.mcp.protocol import ProtocolError
from frappe_assistant_core.tests.test_fac_cloud_only_tools import FacCloudCallerTestCase, _mint
from frappe_assistant_core.utils.plugin_manager import get_plugin_manager

# Flagged in system_skills.json: a Workflow skill, so skills/list would list it.
FLAGGED = "rich-components"
# Documents generate_document, a faco tool: hidden without any flag.
FACO_TOOL_SKILL = "document-authoring"
# Core skills every client keeps.
CORE_WORKFLOW = "migrate-data"
CORE_TOOL_SKILL = "list-documents-usage"

EXPECTED_FLAGGED = {
    "rich-components",
    "pages-in-chat",
    "fac-page",
    "mockup-kit",
    "page-reports",
    "page-trackers",
    "test-page-as",
    "crm-follow-up",
    "frappe-app-pages",
    "raven-bot",
}


def _listed_ids() -> set[str]:
    return {entry["frontmatter"]["name"] for entry in skills.handle_skills_list({})["skills"]}


def _resource_ids() -> set[str]:
    return {r["uri"].removeprefix("fac://skills/") for r in handle_resources_list()["resources"]}


class TestFacCloudOnlySkills(FacCloudCallerTestCase):
    def test_another_client_does_not_list_faco_only_skills(self):
        self._as_caller(_mint(self.user, self.other_client))

        self.assertNotIn(FLAGGED, _listed_ids())
        self.assertIn(CORE_WORKFLOW, _listed_ids())
        resources = _resource_ids()
        self.assertNotIn(FLAGGED, resources)
        self.assertNotIn(FACO_TOOL_SKILL, resources)
        self.assertIn(CORE_TOOL_SKILL, resources)

    def test_fac_cloud_lists_them(self):
        self._as_caller(_mint(self.user, self.fac_cloud_client))

        self.assertIn(FLAGGED, _listed_ids())
        self.assertTrue({FLAGGED, FACO_TOOL_SKILL, CORE_TOOL_SKILL} <= _resource_ids())

    def test_a_hidden_skill_reads_as_one_that_does_not_exist(self):
        self._as_caller(_mint(self.user, self.other_client))

        for skill_id in (FLAGGED, FACO_TOOL_SKILL):
            uri = f"skill://{skill_id}/SKILL.md"
            with self.assertRaises(ProtocolError) as hidden:
                skills.handle_skills_get({"uri": uri})
            with self.assertRaises(ProtocolError) as missing:
                skills.handle_skills_get({"uri": "skill://no-such-skill/SKILL.md"})
            self.assertEqual(hidden.exception.code, missing.exception.code)
            with self.assertRaises(ProtocolError):
                skills.read_skill_resource(uri)
            with self.assertRaisesRegex(ValueError, "Skill not found"):
                handle_resources_read({"uri": f"fac://skills/{skill_id}"})

    def test_fac_cloud_reads_them(self):
        self._as_caller(_mint(self.user, self.fac_cloud_client))

        self.assertEqual(
            skills.handle_skills_get({"uri": f"skill://{FLAGGED}/SKILL.md"})["skill"]["frontmatter"]["name"],
            FLAGGED,
        )
        self.assertTrue(handle_resources_read({"uri": f"fac://skills/{FACO_TOOL_SKILL}"})["contents"])

    def test_a_request_without_a_bearer_token_is_treated_as_another_client(self):
        # A session cookie or API key caller: the filter fails closed, as the tool filter does.
        self._as_caller(None)

        self.assertNotIn(FLAGGED, _listed_ids())


class TestWhichSkillsAreFacCloudOnly(FacCloudCallerTestCase):
    def test_the_manifest_flags_the_faco_only_workflow_skills(self):
        manifest = json.load(open(frappe.get_app_path("frappe_assistant_core", "data", "system_skills.json")))
        flagged = {entry["skill_id"] for entry in manifest if entry.get("fac_cloud_only")}
        self.assertEqual(flagged, EXPECTED_FLAGGED)

    def test_the_faco_plugins_tools_count_whether_or_not_it_is_enabled(self):
        # Read from the plugin's own declaration, so a site that switched the faco plugin off still
        # hides the skills of its tools. No test here enables or disables a plugin: that commits.
        declared = get_plugin_manager().get_declared_fac_cloud_only_tools()
        self.assertTrue({"generate_document", "get_crm_activity", "attach_chat_file"} <= declared)
        self.assertNotIn("list_documents", declared)
