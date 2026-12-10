# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
#
# This program is free software: you can redistribute it and/or modify
# it under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.

"""
Tests for the system skill and prompt template manifests.

`_install_system_skills` skips a manifest entry whose content file is missing
and only logs it, so a typo in `content_file` ships a skill that never
installs. These tests fail on that instead, and pin that retired system
entries are removed from sites that already have them.
"""

import json
import os
import re

import frappe

from frappe_assistant_core.plugins.faco.tools.generate_document import GenerateDocument
from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.migration_hooks import (
    _install_system_prompt_templates,
    _install_system_skills,
)

APP_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO_DIR = os.path.dirname(APP_DIR)

SETUP_SKILLS = (
    "site-health-check",
    "setup-change-protocol",
    "guided-setup",
    "add-custom-field",
    "set-up-approval-workflow",
    "configure-naming-series",
)
CUSTOMISATION_SKILLS = (
    "server-script",
    "client-script",
    "print-format",
    "custom-report",
    "notification-setup",
)
RETIRED_TEMPLATE = "export_fac_skills"

RICH_COMPONENTS = "rich-components"
# Writing a fence is not a tool call, so FACO only loads this skill when its line says the fences
# need it. Without it FACO wrote steps and tabs bodies as JSON (#35329): the line names each fence
# and says only chart takes JSON.
RICH_COMPONENT_FENCES = ("callout", "metric", "steps", "accordion", "tabs", "chart")

MIGRATE_DATA = "migrate-data"
# The words users start a migration with (#34004): the description is what makes FACO load it.
MIGRATE_DATA_TRIGGERS = ("migrate", "import my", "Tally")
FAC_PAGE = "fac-page"
# Asked to put pages together, FACO built a Workspace: only the description makes it load the skill
# that says a FAC Page Group does that.
FAC_PAGE_GROUP_TRIGGERS = ("one app", "tabs", "FAC Page Group")
MIGRATE_DATA_STEPS = (
    "Session",
    "Mapping",
    "Cleaning",
    "Dry run",
    "Fixes",
    "Import",
    "Failed rows",
    "Report",
)
# Code names the page uses that are arguments or result keys, not tools. ask_user is a
# FAC Cloud tool, so it has no file on the site.
NOT_TOOLS = {
    "ask_user",
    "closest",
    "cut_off_choices",
    "documents",
    "failed_rows_file",
    "fixes",
    "google_sheets_url",
    "import_session",
    "likely",
    "mapping",
    "migration_plan",
    "old_id_columns",
    "opening_setup",
    "plan",
    "plan_settings",
    "session_id",
    "status",
}
TOOL_FAILURE_HEADING = "## When an import tool fails"
DELEGATION_HEADING = "## Keep the migration in this conversation"
UNDO_HEADING = "## When the user asks to undo an import"


def _load_manifest(name: str) -> list:
    with open(os.path.join(APP_DIR, "data", name), encoding="utf-8") as f:
        return json.load(f)


def _skill_content(content_file: str) -> str:
    with open(os.path.join(REPO_DIR, "docs", "skills", content_file), encoding="utf-8") as f:
        return f.read()


def _one_line(text: str) -> str:
    """The text with its line wrapping undone, so a phrase is found wherever the page wraps it."""
    return " ".join(text.split())


def _tool_files() -> set:
    return {
        os.path.splitext(name)[0]
        for plugin in os.listdir(os.path.join(APP_DIR, "plugins"))
        if os.path.isdir(os.path.join(APP_DIR, "plugins", plugin, "tools"))
        for name in os.listdir(os.path.join(APP_DIR, "plugins", plugin, "tools"))
        if name.endswith(".py")
    }


class TestSystemSkillManifest(BaseAssistantTest):
    def test_every_entry_has_its_content_file(self):
        for entry in _load_manifest("system_skills.json"):
            path = os.path.join(REPO_DIR, "docs", "skills", entry["content_file"])
            self.assertTrue(os.path.isfile(path), f"{entry['skill_id']}: {path} missing")
            with open(path, encoding="utf-8") as f:
                self.assertTrue(f.read().strip(), f"{entry['skill_id']}: content is empty")

    def test_skill_ids_are_unique_and_well_formed(self):
        ids = [entry["skill_id"] for entry in _load_manifest("system_skills.json")]
        self.assertEqual(len(ids), len(set(ids)))
        for skill_id in ids:
            self.assertRegex(skill_id, re.compile(r"^[a-z0-9_-]+$"))

    def test_setup_skills_install_as_published_system_skills(self):
        _install_system_skills()

        for skill_id in SETUP_SKILLS + CUSTOMISATION_SKILLS:
            skill = frappe.db.get_value(
                "FAC Skill",
                {"skill_id": skill_id},
                ["is_system", "status", "skill_type", "content"],
                as_dict=True,
            )
            self.assertIsNotNone(skill, f"{skill_id} was not installed")
            self.assertEqual(skill.is_system, 1)
            self.assertEqual(skill.status, "Published")
            self.assertEqual(skill.skill_type, "Workflow")
            self.assertTrue(skill.content.startswith("# "))

    def test_customisation_skills_registered(self):
        entries = {e["skill_id"]: e for e in _load_manifest("system_skills.json")}
        for skill_id in CUSTOMISATION_SKILLS:
            self.assertIn(skill_id, entries)
            entry = entries[skill_id]
            self.assertEqual(entry["skill_type"], "Workflow")
            self.assertEqual(entry["status"], "Published")
            self.assertEqual(entry["visibility"], "Public")
            path = os.path.join(REPO_DIR, "docs", "skills", entry["content_file"])
            self.assertTrue(os.path.isfile(path), f"{skill_id}: {path} missing")
            with open(path, encoding="utf-8") as f:
                self.assertIn("setup-change-protocol", f.read(), skill_id)

    def test_add_custom_field_undo_note_corrected(self):
        path = os.path.join(REPO_DIR, "docs", "skills", "add_custom_field.md")
        with open(path, encoding="utf-8") as f:
            text = f.read()
        self.assertNotIn("drop any values", text)
        self.assertNotIn("drops the column", text)
        self.assertIn("keeps its database column", text)

    def test_add_custom_field_reports_placement_and_links_the_form(self):
        text = self._read_skill("add_custom_field.md")
        self.assertIn("`location`", text)
        self.assertIn("did not choose that place, move it before you report", text)
        self.assertIn("`applies_to.url`", text)
        self.assertIn("Never offer the link to the Custom Field record", text)
        self.assertIn("keeps its database column", text)

    def test_conditions_are_said_as_sentences_not_expressions(self):
        wording = {
            "setup_change_protocol.md": "never as an expression such as",
            "notification.md": "never as the expression",
            "set_up_approval_workflow.md": "never as the expression",
        }
        for name, phrase in wording.items():
            self.assertIn(phrase, self._read_skill(name), name)
        protocol = self._read_skill("setup_change_protocol.md")
        self.assertIn("when the grand total is over 100,000", protocol)
        self.assertIn("Pasting a raw condition", protocol)

    def _read_skill(self, name: str) -> str:
        with open(os.path.join(REPO_DIR, "docs", "skills", name), encoding="utf-8") as f:
            return f.read()

    def test_server_script_skill_states_what_scripts_off_really_does(self):
        text = self._read_skill("server_script.md")
        self.assertNotIn("would do nothing", text)
        self.assertNotIn("System Manager can switch", text)
        self.assertIn("private bench", text)

    def test_report_print_notification_skills_do_not_claim_system_manager_only(self):
        for name in ("custom_report.md", "print_format.md", "notification.md"):
            text = self._read_skill(name)
            self.assertNotIn("Only a System Manager", text, name)
            self.assertNotIn("needs a System Manager", text, name)
        protocol = self._read_skill("setup_change_protocol.md")
        step_one = protocol.split("1. **Check who")[1].split("If the user isn't one")[0]
        for doctype in ("`Report`", "`Print Format`", "`Notification`"):
            self.assertNotIn(doctype, step_one)

    def test_customisation_skills_ask_before_the_switched_off_fallback_and_hide_names(self):
        self.assertIn("Ask the user before", self._read_skill("server_script.md"))
        self.assertIn("ask whether to go ahead", self._read_skill("custom_report.md"))
        for skill_id in CUSTOMISATION_SKILLS:
            entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == skill_id)
            self.assertIn("Never show", self._read_skill(entry["content_file"]), skill_id)

    def test_publishing_and_switching_on_ask_with_the_final_code_even_on_the_plan(self):
        # FAC Cloud shows the card for a write that switches something on, plan or not.
        stale = (
            "unless the approved build plan marked the page as going live",
            "so the approved plan covers it",
            "so the approved plan is that yes",
            "or the plan entry for switching it on",
            "(or its plan entry)",
        )
        for name in ("fac_page.md", "server_script.md", "setup_change_protocol.md"):
            text = self._read_skill(name)
            self.assertIn("asks once, with the final code, even when it is on the plan", text, name)
            self.assertIn("so the user sees it coming", text, name)
            for phrase in stale:
                self.assertNotIn(phrase, text, name)

    def test_switch_on_card_is_the_go_ahead_and_testing_follows(self):
        # Switching code on always shows the card, so a chat question first asks twice.
        steps = {
            "server_script.md": "7. **Create it",
            "client_script.md": "6. **Create it",
            "notification.md": "6. **Show the plan",
            "custom_report.md": "7. **Create it",
        }
        for name, marker in steps.items():
            step = self._read_skill(name).split(marker)[1].split("\n")[0]
            self.assertNotIn("whether to go ahead", step, name)
            self.assertNotIn("Only after they say yes", step, name)
            self.assertIn("the card is the user's go-ahead", step, name)
            self.assertIn("straight away", step, name)
            self.assertLess(step.index("the card is the user's go-ahead"), step.index("straight away"), name)
            self.assertIn("switch it off again", step, name)

    def test_skills_say_editing_live_code_asks_even_on_the_plan(self):
        for name in (
            "setup_change_protocol.md",
            "frappe_app_pages.md",
            "client_script.md",
            "server_script.md",
        ):
            self.assertIn("live code", self._read_skill(name), name)

    def test_report_builder_example_uses_fields_and_notification_warns_about_blocked_saves(self):
        report = self._read_skill("custom_report.md")
        self.assertIn('\\"fields\\": [[', report)
        self.assertNotIn('\\"columns\\": [[', report)
        self.assertIn("private bench", report)
        self.assertIn("blocks saving or submitting", self._read_skill("notification.md"))

    def test_customisation_skills_name_records_by_purpose_not_by_value(self):
        rule = (
            "Name records by what they do, never by a value that may change "
            "(no limits, percentages or dates in names)"
        )
        for name in (
            "server_script.md",
            "client_script.md",
            "notification.md",
            "custom_report.md",
            "print_format.md",
            "setup_change_protocol.md",
        ):
            text = self._read_skill(name)
            self.assertIn(rule, text, name)
            self.assertIn(
                "'Discount limit on Sales Invoice submit', not 'Block discount above 15%'", text, name
            )
            self.assertIn("Changing a value never needs a rename.", text, name)

    def test_migrate_data_installs_as_a_published_workflow(self):
        _install_system_skills()

        skill = frappe.db.get_value(
            "FAC Skill",
            {"skill_id": MIGRATE_DATA},
            ["is_system", "status", "skill_type", "content"],
            as_dict=True,
        )
        self.assertIsNotNone(skill, f"{MIGRATE_DATA} was not installed")
        self.assertEqual(skill.is_system, 1)
        self.assertEqual(skill.status, "Published")
        self.assertEqual(skill.skill_type, "Workflow")
        self.assertTrue(skill.content.startswith("# Migrate Data"))

    def test_migrate_data_description_has_the_users_words(self):
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == MIGRATE_DATA)
        for words in MIGRATE_DATA_TRIGGERS:
            self.assertIn(words.lower(), entry["description"].lower())

    def test_fac_page_description_covers_putting_pages_together(self):
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == FAC_PAGE)
        for words in FAC_PAGE_GROUP_TRIGGERS:
            self.assertIn(words.lower(), entry["description"].lower())

    def test_rich_components_description_tells_when_to_load_it(self):
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == RICH_COMPONENTS)
        description = entry["description"]
        for fence in RICH_COMPONENT_FENCES:
            self.assertIn(f"```{fence}", description)
        self.assertIn("before", description.lower())
        self.assertIn("only ```chart takes json", description.lower())

    def test_migrate_data_lists_the_steps_in_order(self):
        content = _skill_content("migrate_data.md")
        positions = [content.find(f"**{step}**") for step in MIGRATE_DATA_STEPS]
        self.assertNotIn(-1, positions, dict(zip(MIGRATE_DATA_STEPS, positions)))
        self.assertEqual(positions, sorted(positions))

    def test_migrate_data_cleaning_checks_the_file_before_its_fixes(self):
        # A fix names a group of the last check, so a first call with fixes finds no group:
        # the Cleaning step has to say to check the file first.
        row = next(line for line in _skill_content("migrate_data.md").splitlines() if "**Cleaning**" in line)
        tool = row.split("|")[3]
        self.assertIn("`dry_run_import`", tool)
        self.assertIn("`fixes`", tool)
        self.assertLess(tool.find("`dry_run_import`"), tool.find("then"), row)
        self.assertLess(tool.find("then"), tool.find("`fixes`"), row)

    def test_a_plans_sign_off_is_asked_for_by_the_plan(self):
        # The sign-off covers a plan's files with migration_plan (#34549); the plan page still said
        # import_session = the plan's sessions, which takes in no earlier test run but isn't the scope
        # the report states
        content = _one_line(_skill_content("run_migration_plan.md"))
        self.assertIn("`migration_plan` = the plan", content)
        self.assertNotIn("`import_session` = the plan's sessions", content)

    def test_migrate_data_names_only_tools_and_skills_that_exist(self):
        # The page is the model's guide to the tools: a renamed or removed tool left in it
        # sends FACO to a tool that isn't there.
        content = _skill_content("migrate_data.md")
        tools = _tool_files()
        for name in set(re.findall(r"`([a-z][a-z0-9_]*)`", content)) - NOT_TOOLS:
            self.assertIn(name, tools, f"migrate_data.md names `{name}`, which is not a tool")

        skill_ids = {e["skill_id"] for e in _load_manifest("system_skills.json")}
        for skill_id in re.findall(r'get_skill\("([a-z0-9_-]+)"\)', content):
            self.assertIn(skill_id, skill_ids)

    def _tool_failure_rule(self) -> str:
        # The section the rule lives in (#34410): FACO fell back to create_document there.
        content = _skill_content("migrate_data.md")
        self.assertIn(TOOL_FAILURE_HEADING, content)
        return _one_line(content.split(TOOL_FAILURE_HEADING)[1].split("\n## ")[0])

    def test_migrate_data_stops_and_reports_when_an_import_tool_fails(self):
        rule = self._tool_failure_rule()
        for tool in (
            "start_import_session",
            "set_column_mapping",
            "dry_run_import",
            "start_import",
            "plan_migration",
            "run_migration_plan",
            "import_opening_balances",
        ):
            self.assertIn(f"`{tool}`", rule, tool)
        self.assertIn("fails or isn't available", rule)
        self.assertIn("tell the user it failed and what the error was", rule)
        self.assertIn("Then stop.", rule)

    def test_migrate_data_never_falls_back_to_create_document(self):
        rule = self._tool_failure_rule()
        self.assertIn("Never import the file's records another way", rule)
        for words in ("`create_document`", "`update_document`", "one record at a time", "`documents` list"):
            self.assertIn(words, rule, words)

    def test_migrate_data_keeps_a_migration_out_of_helpers(self):
        # #34410: in Auto mode FACO handed the migration to helper tasks, which have no import tools
        content = _skill_content("migrate_data.md")
        self.assertIn(DELEGATION_HEADING, content)
        rule = _one_line(content.split(DELEGATION_HEADING)[1].split("\n## ")[0])
        self.assertIn("Never hand a migration, or any step of it, to a helper task (delegating it)", rule)
        self.assertIn("helpers don't have the import tools", rule)

    def test_migrate_data_never_undoes_an_import(self):
        # "Undo that import" deleted the customers created after a minute, at once, with no question.
        # Imports are not undone (2026-11-09): the user approved the import and ran it.
        content = _skill_content("migrate_data.md")
        self.assertNotIn("## Undoing an import", content)
        self.assertIn(UNDO_HEADING, content)
        rule = _one_line(content.split(UNDO_HEADING)[1].split("\n## ")[0])
        self.assertIn("FAC doesn't undo imports", rule)
        self.assertIn("never delete the imported records yourself", rule)
        self.assertIn("not by creation time, owner or a name pattern", rule)
        self.assertIn("`delete_document`", rule)

    def test_migrate_data_never_drops_a_column_unasked(self):
        # "State has no direct Customer field, so I'll skip it": the customers got the default territory
        content = _one_line(_skill_content("migrate_data.md"))
        self.assertIn('A column goes to "Don\'t Import" only when the user says so.', content)

    def test_migrate_data_never_replaces_a_users_value_unasked(self):
        content = _one_line(_skill_content("migrate_data.md"))
        self.assertIn(
            "A value from the user's file is never replaced by a different value "
            '(for example "Retail" with "Commercial") unless the user chose that in a fix group.',
            content,
        )
        self.assertIn("Close matches are offered, never applied unasked.", content)

    def test_create_document_skill_is_not_a_way_to_import_a_file(self):
        text = _one_line(self._read_skill("create_document.md"))
        self.assertIn("`documents` is not a way to import a user's file", text)
        self.assertIn("`start_import_session`", text)
        self.assertIn("if they fail, stop and tell the user", text)
        # The exception stays: a session's missing masters, with import_session.
        self.assertIn("## Missing masters of an import", text)

    def test_installed_migrate_data_skill_has_the_tool_failure_rule(self):
        _install_system_skills()

        content = frappe.db.get_value("FAC Skill", {"skill_id": MIGRATE_DATA}, "content")
        self.assertIn(TOOL_FAILURE_HEADING, content)
        self.assertIn("Never import the file's records another way", content)

    def test_personal_pages_are_built_without_a_plan(self):
        # A personal page reads only what its owner may and asks before any change; a plan card adds nothing.
        self.assertIn("Don't call `propose_build_plan` or `ask_user`", self._read_skill("pages_in_chat.md"))
        for name in ("fac_page.md", "setup_change_protocol.md"):
            text = self._read_skill(name)
            self.assertIn('get_skill("pages-in-chat")', text, name)
            self.assertRegex(text, r"needs no plan|without a plan", name)

    def test_a_pdf_of_the_sites_figures_is_a_page_not_generate_document(self):
        self.assertIn('get_skill("pages-in-chat")', self._read_skill("document_authoring.md"))
        self.assertIn("pages-in-chat", GenerateDocument().description)
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == "pages-in-chat")
        self.assertIn("instead of generate_document", entry["description"])

    def test_faco_tests_a_page_before_calling_it_done(self):
        # The user judges a page by its figures and never sees its code, so FACO checks them first.
        text = self._read_skill("pages_in_chat.md")
        self.assertIn("**Test it before you say it's done.**", text)
        self.assertIn("`page_errors`", text)
        self.assertIn("run the page's queries yourself", text)
        self.assertIn(
            "Never call a page done while it shows errors or empty figures you can't explain.", text
        )
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == "pages-in-chat")
        self.assertIn("test it before saying it is done", entry["description"])

    def test_personal_pages_have_no_run_step(self):
        # A personal page runs on its own in its read-only frame; no skill may send the user to run it.
        for name in ("pages_in_chat.md", "fac_page.md"):
            text = self._read_skill(name)
            for step in ("Run new version", "View code", "View changes"):
                self.assertNotIn(step, text, f"{name}: {step}")
        text = self._read_skill("pages_in_chat.md")
        self.assertIn("**Everything else asks the user first**", text)
        self.assertIn("**Allow for this page**", text)

    def test_pages_in_chat_says_the_page_opens_by_itself(self):
        text = self._read_skill("pages_in_chat.md")
        self.assertNotIn("Point to the chip", text)
        self.assertIn("opens beside the chat as soon as your create saves", text)

    def test_page_data_is_explored_with_read_tools_that_dont_ask(self):
        # run_database_query asks on every call (raw SQL skips user permissions); three such cards
        # came before the page in the Ep.19 take. The permission-checked read tools don't ask.
        text = self._read_skill("pages_in_chat.md")
        self.assertIn("**look at the data with the read tools that don't ask**", text)
        self.assertIn("`group_by` and `aggregate`", text)
        self.assertIn("Don't use `run_database_query`", text)
        self.assertIn("Totals per month or week belong in the page's script", text)

    def test_a_doctypes_fields_come_from_get_doctype_info_not_python(self):
        # #34574: in the Ep.19 take FACO ran run_python_code (it always asks) to read DocField, which a
        # user can't read, and the call failed.
        for name in ("pages_in_chat.md", "fac_page.md"):
            text = self._read_skill(name)
            self.assertIn("never `run_python_code` or a read of `DocField`", text, name)

    def test_shared_pages_are_checked_for_errors_and_their_api_limits(self):
        # #34516: a published page broke its own API's 62-day limit, and only the user found out.
        text = self._read_skill("fac_page.md")
        self.assertIn("`browser_capture_diagnostics`", text)
        self.assertIn("Fix any script error before you say the page is done", text)
        self.assertIn("within the limits of that API", text)

    def test_a_page_is_checked_in_the_chat_app_with_the_screenshot_alone(self):
        # #34515: the Desk-only steps came first, so FACO in the chat app reached for tools it can't run there.
        step = self._read_skill("fac_page.md").split("Once it is published, look at it.")[1].split("\n5. ")[0]
        self.assertIn("work only in the Desk widget", step)
        self.assertLess(step.index("`page_errors`"), step.index("`browser_navigate_to`"))

    def test_a_page_is_tested_as_each_role_before_the_go_live_card(self):
        text = self._read_skill("fac_page.md")
        self.assertLess(text.index("`test_page_as`"), text.index("4. **Publish with one card.**"))
        self.assertIn("sent no request and changed nothing on screen", text)

    def test_retired_export_template_is_removed(self):
        self.assertNotIn(
            RETIRED_TEMPLATE,
            {t.get("prompt_id") for t in _load_manifest("system_prompt_templates.json")},
        )
        if not frappe.db.exists("Prompt Template", {"prompt_id": RETIRED_TEMPLATE}):
            frappe.get_doc(
                {
                    "doctype": "Prompt Template",
                    "prompt_id": RETIRED_TEMPLATE,
                    "title": "Export FAC Skills as Claude Skills",
                    "status": "Published",
                    "description": "Retired system template.",
                    "template_content": "Export the skills.",
                    "is_system": 1,
                }
            ).insert(ignore_permissions=True)

        _install_system_prompt_templates()

        self.assertFalse(frappe.db.exists("Prompt Template", {"prompt_id": RETIRED_TEMPLATE}))

    def test_pages_from_reports_read_through_fac_report(self):
        # A page that recomputes a report, or draws 0 for a report its viewer may not run,
        # shows figures that disagree with ERPNext.
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == "page-reports")
        self.assertEqual((entry["status"], entry["visibility"]), ("Published", "Public"))
        text = self._read_skill("page_reports.md")
        for claim in (
            "fac.report(",
            "no_access",
            "preparing",
            '"error"',
            "report_access",
            "Never recompute",
            "group_by_party",
        ):
            self.assertIn(claim, text)
        for name in ("pages_in_chat.md", "fac_page.md", "mockup_kit.md"):
            self.assertIn('get_skill("page-reports")', self._read_skill(name), name)

    def test_tracker_pages_skill_teaches_the_pattern(self):
        # FACO learns the order tracker only from this page: a missing rule is a page that counts
        # wrong, reads per row, or breaks for a viewer who cannot read one of its doctypes.
        entry = next(e for e in _load_manifest("system_skills.json") if e["skill_id"] == "page-trackers")
        self.assertEqual((entry["status"], entry["visibility"]), ("Published", "Public"))
        self.assertTrue(entry["fac_cloud_only"])
        text = _one_line(self._read_skill("page_trackers.md"))
        for claim in (
            "fac.rollUp(",
            "fac.summary(",
            "fac.rows(",
            "fac.link(",
            "cap",
            "200",
            "median",
            "confirm",
            "not available",
            "test_page_as",
            "never one row per child record",
            "Not for",
        ):
            self.assertIn(claim, text)

    def test_tracker_example_reads_are_ones_the_publish_check_can_name(self):
        # Every tracker built from the example went live with a "Not checked:
        # frappe.db.get_list(doctype" banner: the publish check reads literal doctypes only.
        from frappe_assistant_core.utils.page_access import page_calls

        text = self._read_skill("page_trackers.md")
        script = re.search(r"```js tracker-example\n(.*?)```", text, re.S).group(1)
        calls = page_calls(script)
        self.assertEqual(calls["unchecked"], [])
        # null now means refused: a catch-all would hide a real error as "not available".
        self.assertNotIn("frappe.db.get_list", script)
        self.assertNotIn(".catch(", script)
        self.assertIn('fac.list("Sales Order"', script)
        for doctype in (
            "Sales Order",
            "Work Order",
            "Job Card",
            "Delivery Note",
            "Bin",
            "Quality Inspection",
        ):
            self.assertIn(doctype, calls["reads"])

    def test_tracker_role_that_cannot_read_the_tracked_doctype_is_handed_back(self):
        # Live runs: Manufacturing User cannot read Sales Order under standard roles, and FACO
        # built a second listing from Work Orders that crashed instead of asking the user.
        text = _one_line(self._read_skill("page_trackers.md"))
        self.assertIn("cannot read the tracked doctype itself", text)
        self.assertIn("never build a second way to list them", text)

    def test_tracker_norms_measure_stages_the_way_the_page_counts_days(self):
        # In a live run FACO took norms from Job Card working time (minutes) while the page counts
        # days in stage with the queue: every operation would have shown over its norm.
        text = _one_line(self._read_skill("page_trackers.md"))
        self.assertIn("Measure each stage the way the page counts its days", text)
        self.assertIn("never a Job Card's working time", text)

    def test_tracker_norms_read_completed_job_cards_before_claiming_no_history(self):
        # In two live runs FACO saw same-day Job Card times, said the site had no history and
        # proposed placeholder norms, though 50 completed Job Cards carried start and end dates.
        text = _one_line(self._read_skill("page_trackers.md"))
        self.assertIn("Completed Job Cards carry `actual_start_date` and `actual_end_date`", text)
        self.assertIn("A card that starts and ends on the same day is history", text)
        self.assertIn("Say the site has too little history only when that read finds", text)

    def test_tracker_shares_with_the_roles_the_user_named(self):
        # In a live run FACO shared the page with more roles than the user asked for, following
        # the skill's "typically Sales, Manufacturing and Stock roles".
        text = _one_line(self._read_skill("page_trackers.md"))
        self.assertIn("Share it with exactly the roles the user named", text)
        self.assertIn("ask before you add one", text)
        self.assertNotIn("typically Sales, Manufacturing and Stock roles", text)

    def test_tracker_norms_are_confirmed_before_the_page_is_built(self):
        # In a live run FACO built and published the page, then asked the user to confirm norms.
        text = _one_line(self._read_skill("page_trackers.md"))
        self.assertIn("Wait for the user to confirm the norms before you build the page", text)

    def test_a_read_the_role_is_not_meant_to_have_does_not_block_publishing(self):
        # A tracker shared with Sales, Manufacturing and Stock meets refused reads under standard
        # ERPNext roles; a rule that every refusal blocks left it a draft forever in a live run.
        text = _one_line(self._read_skill("test_page_as.md"))
        self.assertNotIn("A `refused` request means the page is not done.", text)
        self.assertIn("A `refused` request the role should be allowed means the page is not done", text)
        self.assertIn("shows that part as not available", text)

    def test_tracker_pages_skill_states_the_rules_ordinary_sites_reach(self):
        # Each rule is a count that disagreed with ERPNext on an ordinary site when it was missing:
        # stock lines, uninspected items, queues between operations, backflush, refused reads.
        # The prose only: the example script uses the same words, and FACO reads the rules here.
        text = _one_line(self._read_skill("page_trackers.md").split("## The worked example")[0])
        for claim in (
            "`Bin`",
            "qty - delivered_qty",
            "no inspection",
            "waits from the previous operation's end",
            "material is done once its first operation starts",
            "Received",
            "today included",
            "Unknown",
            "Shipped shows no number",
            "`material_request_item`",
            "Manufactured",
            "`material_request_type` Purchase",
            "A Late order is Late and an At risk order is At risk even with a stage the viewer cannot read",
            "`is_return`",
        ):
            self.assertIn(claim, text)

    def test_tracker_blocks_are_taught(self):
        # FACO learns the blocks only from these skills; a block that is not named here is never used.
        text = self._read_skill("mockup_kit.md")
        for claim in (
            "fac.summary(",
            "fac.rows(",
            "fac.legend(",
            "fac.link(",
            "fac.stageCell(",
            "fac.rollUp(",
            "not_applicable",
            "normText",
            'get_skill("page-trackers")',
        ):
            self.assertIn(claim, text)
        rules = self._read_skill("fac_page.md")
        for claim in ("one row per business object", "never one row per child record"):
            self.assertIn(claim, rules)
        self.assertIn("fac.summary(", self._read_skill("pages_in_chat.md"))

    def test_fac_list_is_taught_for_reads_some_viewers_are_refused(self):
        # Desk's frappe.db.get_list never settles on a 403 and opens "Not permitted" over the page,
        # so a page shared with roles that cannot read a doctype must read it with fac.list.
        text = _one_line(self._read_skill("mockup_kit.md"))
        for claim in (
            "fac.list(doctype, { fields, filters, order_by, limit, parent_doctype })",
            "`null` when the server refuses this viewer the read",
            'no "Not permitted" dialog, no page error',
            "Any other failure",
            "rejects",
            "the default `limit` is 0",
        ):
            self.assertIn(claim, text)
        for name in ("fac_page.md", "pages_in_chat.md"):
            text = _one_line(self._read_skill(name))
            self.assertIn("fac.list(", text, name)
            self.assertIn("some viewers cannot read", text, name)
        self.assertIn("Read with `fac.list(`", _one_line(self._read_skill("page_trackers.md")))

    def test_pages_are_created_with_a_description(self):
        # The Desk Pages gallery shows each page's description under its title.
        self.assertIn("`description`", self._read_skill("pages_in_chat.md"))
        text = self._read_skill("fac_page.md")
        self.assertIn('"description":', text)
        self.assertIn("Pages list", text)

    def test_pages_edit_records_with_the_blocks(self):
        # Hand-written frappe.ui dialogs break a page beside the chat; the page tools work everywhere.
        text = self._read_skill("mockup_kit.md")
        for claim in ("fac.editList(", "fac.editText(", "fac.periodPicker(", "fac.canWrite(", "mk-section"):
            self.assertIn(claim, text)
        self.assertIn("fac.editList", self._read_skill("fac_page.md"))
        self.assertIn("fac.editList", self._read_skill("pages_in_chat.md"))

    def test_pages_people_type_into_keep_each_unit_to_its_team(self):
        # A unit's record must be editable by its own team only, enforced on the server, without
        # User Permissions that would hide other units' sections from the meeting.
        text = self._read_skill("fac_page.md")
        for claim in (
            "editor_role",
            "Before Save",
            "Track Changes",
            "doctypes",
            "fac.hasRole",
            "User Permissions on Cost Center",
        ):
            self.assertIn(claim, text)
        self.assertIn("fac.hasRole(", self._read_skill("mockup_kit.md"))

    def test_a_unit_record_cannot_change_hands_and_the_rule_is_checked_by_trying_it(self):
        text = self._read_skill("fac_page.md")
        # A unit editor could move another unit's record to their own unit by changing business_unit.
        self.assertIn("set_only_once", text)
        # Viewers read the Business Unit for its editor_role; without read their sections never render.
        self.assertIn("Business Unit doctype `read`", text)
        # test_as_user checks doctype permissions only and never runs the Server Script.
        self.assertIn("test_as_user` cannot see the Server Script", text)

    def test_pages_are_coloured_with_kit_tokens_so_they_follow_desks_theme(self):
        # A page follows Desk's light or dark theme only through the kit's tokens.
        kit = self._read_skill("mockup_kit.md")
        for token in ("var(--mk-bg)", "var(--mk-surface)", "var(--mk-text)", "var(--mk-border)"):
            self.assertIn(token, kit)
        self.assertIn("dark", kit)
        self.assertIn("var(--mk-", self._read_skill("fac_page.md"))

    def test_pages_for_meetings_are_built_in_sections(self):
        # Present mode shows one mk-section per screen, titled by data-title.
        for name in ("mockup_kit.md", "fac_page.md"):
            text = self._read_skill(name)
            self.assertIn("Present", text, name)
            self.assertIn("data-title", text, name)

    def test_page_skills_cover_the_traps_filming_found(self):
        # FACO subtracted one P&L month from the next, though each column is already that month's
        # own figure, and a page could not refresh its "Updated by" line after an inline save.
        self.assertIn("accumulated_values", self._read_skill("page_reports.md"))
        self.assertIn("never subtract one period column from another", self._read_skill("page_reports.md"))
        self.assertIn("onSaved", self._read_skill("mockup_kit.md"))
