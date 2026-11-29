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

"""Which skills an MCP caller may see.

Some skills describe what only FACO can do: a chat fence only FAC Chat renders, a FAC Page, a tool
of the faco plugin. Offered to Claude Desktop they spend its context on instructions it cannot
follow. They are kept to FAC Cloud the way the faco plugin's tools are (``fac_endpoint``): by the
OAuth client of the caller's bearer token, at the MCP endpoint only. FAC's own screens read skills
over a session cookie through ``SkillManager`` and still see every one.

A skill is FAC Cloud's alone when it documents a tool a FAC Cloud-only plugin declares, or when its
system_skills.json entry carries ``"fac_cloud_only": true``.
"""

import json
from collections.abc import Callable, Mapping
from functools import lru_cache

import frappe

from frappe_assistant_core.utils.mcp_caller import request_is_from_fac_cloud
from frappe_assistant_core.utils.plugin_manager import get_plugin_manager


@lru_cache(maxsize=1)
def flagged_skill_ids() -> frozenset[str]:
    """The system skills marked ``fac_cloud_only``. The manifest changes only with the code."""
    path = frappe.get_app_path("frappe_assistant_core", "data", "system_skills.json")
    # nosemgrep: frappe-security-file-traversal — app-bundled skills manifest, fixed path
    with open(path) as manifest:
        return frozenset(entry["skill_id"] for entry in json.load(manifest) if entry.get("fac_cloud_only"))


def visible_to_caller() -> Callable[[Mapping], bool]:
    """A test, for this request's caller, of whether a skill row (skill_id, linked_tool) is theirs to see."""
    if request_is_from_fac_cloud():
        return lambda skill: True
    flagged = flagged_skill_ids()
    tools = get_plugin_manager().get_declared_fac_cloud_only_tools()
    return lambda skill: skill.get("skill_id") not in flagged and skill.get("linked_tool") not in tools
