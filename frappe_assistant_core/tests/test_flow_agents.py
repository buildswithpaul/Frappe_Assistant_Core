"""FAC's agents, triggers and skills in Frappe Flow (frappe_assistant_core/flow/agents.py,
followups.py, triggers.py and skills.py, #35742). Each is written by Flow's own sync, the one
migrate runs, and tools are called through Flow's own tool callback."""

import json
import re
import subprocess
import sys
import unittest
from unittest.mock import patch

import frappe
from frappe.utils import add_days, strip_html, today

from frappe_assistant_core.flow import flow_installed
from frappe_assistant_core.flow.assistant import (
    CONNECTED_APP_TOOLS,
    DATA_MIGRATION_DOC,
    FAC_AGENT_DOC,
    retire_data_migration,
)
from frappe_assistant_core.flow.offered_tools import FLOW_TOOLS
from frappe_assistant_core.flow.skills import FLOW_SKILLS, IN_FLOW, SKILLS, rendered
from frappe_assistant_core.flow.triggers import retire_follow_ups, set_flow_trigger
from frappe_assistant_core.tests.test_flow_tools import APP, FlowChatTestCase
from frappe_assistant_core.tests.test_import_run import ImportRunCase

FOLLOW_UPS = f"{APP}/Follow-ups"
OVERDUE = f"{APP}/Overdue Invoice Follow-up"
STOCK = f"{APP}/Daily Stock Exceptions"
FENCE = re.compile(r"^<import_file_content>(.*)</import_file_content>$", re.DOTALL)
NEEDS_ERPNEXT = unittest.skipUnless(
    "erpnext" in frappe.get_installed_apps(), "the triggers read ERPNext's invoices and stock"
)


class TestFlowSkillFiles(unittest.TestCase):
    def test_the_skills_folder_is_what_docs_skills_renders(self):
        # Edit docs/skills, then: ./env/bin/python -m frappe_assistant_core.flow.skills
        expected = rendered()
        on_disk = {
            str(path.relative_to(SKILLS)): path.read_text(encoding="utf-8")
            for path in SKILLS.rglob("*")
            if path.is_file() and not path.name.startswith(".")
        }
        self.assertEqual(sorted(on_disk), sorted(expected))
        for path, text in expected.items():
            self.assertEqual(on_disk[path], text, f"skills/{path} is out of date")

    def test_fac_still_imports_without_flow(self):
        # Frappe v15 has no Flow, and FAC Chat Settings loads the triggers module on every site.
        # This proves the imports only; the save path's refusal is test_a_trigger_cannot_be_switched_on_without_flow.
        code = (
            "import sys, frappe_assistant_core.hooks, frappe_assistant_core.flow.triggers,"
            " frappe_assistant_core.flow.skills, frappe_assistant_core.flow.assistant,"
            " frappe_assistant_core.flow.fac_cloud;"
            "sys.exit(any(m == 'frappe.flow' or m.startswith('frappe.flow.') for m in sys.modules))"
        )
        self.assertEqual(subprocess.run([sys.executable, "-c", code]).returncode, 0)


class FlowAgentsTestCase(FlowChatTestCase):
    def setUp(self):
        super().setUp()
        self.assistant_on(self.chat_model())

    @staticmethod
    def assistant_on(model: str):
        """Flow's Assistant on `model`: Flow writes it once the site has a model, and Use FAC
        Cloud in Flow (#35737) or the desk moves it to another."""
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME, sync_builtin_assistant

        if frappe.db.exists("Flow Agent", ASSISTANT_AGENT_NAME):
            frappe.db.set_value("Flow Agent", ASSISTANT_AGENT_NAME, "model", model)
        else:
            sync_builtin_assistant(model=model)

    @staticmethod
    def migrate():
        """What migrate runs after FAC is installed or updated, in Flow's order."""
        from frappe.flow.assistant.assistant import sync_builtin_assistant
        from frappe.flow.lib.agent import sync_agents, sync_tools
        from frappe.flow.lib.trigger import sync_triggers

        sync_builtin_assistant()
        sync_agents()
        sync_tools()
        sync_triggers()

    def fac_migrate(self):
        """Migrate on a site with FAC: Flow's hooks reset the Assistant, then FAC's own hooks run,
        those hooks.py lists, in its order."""
        self.migrate()
        for path in frappe.get_hooks("after_migrate", app_name=APP):
            if path.startswith(f"{APP}.flow."):
                frappe.get_attr(path)()

    @staticmethod
    def assistant(table: str) -> list[str]:
        """The Assistant's `tools` or `sub_agents`."""
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

        link = {"tools": "tool", "sub_agents": "agent"}[table]
        return [row.get(link) for row in frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME).get(table)]

    @staticmethod
    def never_written():
        """A site that had none of FAC's agents: one FAC was just installed or updated on."""
        for agent in (FAC_AGENT_DOC, DATA_MIGRATION_DOC, FOLLOW_UPS):
            if frappe.db.exists("Flow Agent", agent):
                # The site's Assistant may name FAC as its sub-agent.
                frappe.delete_doc("Flow Agent", agent, ignore_permissions=True, force=True)

    def system_manager(self, *roles: str) -> str:
        """A System Manager; with ERPNext's Accounts User and Stock User, one who can read what the
        triggers read."""
        roles = roles or (("Accounts User", "Stock User") if "erpnext" in frappe.get_installed_apps() else ())
        return (
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": f"flow-admin-{frappe.generate_hash(length=6)}@example.invalid",
                    "first_name": "Flow Admin",
                    "send_welcome_email": 0,
                    "roles": [{"role": role} for role in ("System Manager", *roles)],
                }
            )
            .insert(ignore_permissions=True)
            .name
        )


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestFacAgentsInFlow(FlowAgentsTestCase):
    # -- skills -------------------------------------------------------------------------

    def test_fac_workflow_skills_are_locked_flow_skills_the_assistant_can_load(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.tools.builtins import bind_load_skill

        self.migrate()

        for name in FLOW_SKILLS:
            skill = frappe.db.get_value(
                "Flow Skill", f"{APP}/{name}", ["app", "is_system_generated", "instructions"], as_dict=True
            )
            self.assertEqual((skill.app, skill.is_system_generated), (APP, 1), name)
            self.assertTrue(skill.instructions.startswith(IN_FLOW), name)
        listed = {row.name for row in frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME).visible_skills()}
        self.assertLessEqual({f"{APP}/{name}" for name in FLOW_SKILLS}, listed)
        # The tool pages are files of migrate-data, not skills of their own on every prompt.
        self.assertFalse(any(name.endswith("-usage") for name in listed))
        loaded = bind_load_skill(ASSISTANT_AGENT_NAME).func(f"{APP}/migrate-data", ctx=None)
        self.assertIn("# Migrate Data", loaded)

    # -- the agents ------------------------------------------------------------------------

    @staticmethod
    def switch_on_directly(field: str):
        # Production reaches this through FAC Chat Settings' Flow tab (switch(), below), which also
        # records who the trigger runs as; the agent only reads the switch, so a write is enough.
        frappe.db.set_single_value("FAC Chat Settings", field, 1)

    def test_migrate_writes_the_agents_on_the_assistants_model(self):
        from frappe.flow.tools.builtins import bind_load_skill

        # A site with several models, its Assistant on an older one: Autopilot once FAC Cloud is in Flow.
        autopilot, _newer = (
            frappe.get_doc(
                {
                    "doctype": "Flow Model",
                    "title": f"FAC agents test {title}",
                    "model_id": "openai/gpt-4o",
                    "enabled": 1,
                }
            ).insert(ignore_permissions=True)
            for title in ("autopilot", "newer")
        )
        self.assistant_on(autopilot.name)
        self.never_written()

        self.migrate()

        fac = frappe.get_doc("Flow Agent", FAC_AGENT_DOC)
        self.assertTrue(fac.is_system_generated)
        self.assertEqual(fac.model, autopilot.name)
        self.assertLessEqual({f"{APP}/{name}" for name in FLOW_SKILLS}, {row.skill for row in fac.skills})
        self.assertIn("# Migrate Data", bind_load_skill(FAC_AGENT_DOC).func(f"{APP}/migrate-data", ctx=None))
        page = bind_load_skill(FAC_AGENT_DOC).func(
            f"{APP}/migrate-data", file="tools/dry-run-import-usage.md", ctx=None
        )
        self.assertTrue(page.startswith(IN_FLOW))
        self.assertFalse(frappe.db.exists("Flow Agent", FOLLOW_UPS))
        self.assertFalse(frappe.db.exists("Flow Agent", DATA_MIGRATION_DOC))

    def test_follow_ups_is_written_on_the_assistants_model_with_only_its_own_tools(self):
        autopilot = frappe.get_doc(
            {
                "doctype": "Flow Model",
                "title": "FAC agents test follow-ups",
                "model_id": "openai/gpt-4o",
                "enabled": 1,
            }
        ).insert(ignore_permissions=True)
        self.assistant_on(autopilot.name)
        self.never_written()
        self.switch_on_directly("flow_stock_exceptions")

        self.migrate()

        follow_ups = frappe.get_doc("Flow Agent", FOLLOW_UPS)
        self.assertEqual(follow_ups.model, autopilot.name)
        # Its tools are its whole reach: none of Flow's own (code, APIs, actions, deletes).
        self.assertEqual(
            sorted(row.tool for row in follow_ups.tools),
            sorted(
                f"{APP}/{name}"
                for name in (
                    "overdue_invoices",
                    "assign_follow_up",
                    "stock_exceptions",
                    "assign_stock_exceptions",
                )
            ),
        )

    def test_a_site_without_a_model_skips_the_agents_and_says_why(self):
        from frappe.flow.lib.agent import sync_agents

        self.never_written()
        self.switch_on_directly("flow_stock_exceptions")
        # A site that has Flow but no model yet: Flow's Assistant was never written.
        with patch("frappe_assistant_core.flow.agents.ASSISTANT_AGENT_NAME", "frappe/No Such Agent"), patch(
            "frappe.flow.utils.system_generated.log_skipped"
        ) as logged:
            sync_agents()

        self.assertFalse(frappe.db.exists("Flow Agent", FAC_AGENT_DOC))
        skipped = [call.args[0] for call in logged.call_args_list]
        self.assertIn(f"Flow Agent {FAC_AGENT_DOC} skipped", skipped)
        self.assertIn(f"Flow Agent {FOLLOW_UPS} skipped", skipped)

    def test_a_sites_first_model_writes_the_agents_at_once(self):
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills

        # Flow writes the apps' skills on install, before the site has a model.
        sync_skills()
        self.never_written()

        # What adding a model in Flow's setup does.
        frappe.get_doc(
            {
                "doctype": "Flow Model",
                "title": "FAC agents first model",
                "model_id": "openai/gpt-4o",
                "enabled": 1,
            }
        ).insert(ignore_permissions=True)

        self.assertTrue(frappe.db.exists("Flow Agent", FAC_AGENT_DOC))
        self.assertFalse(frappe.db.exists("Flow Agent", FOLLOW_UPS))

    def test_a_sites_first_model_writes_follow_ups_too_when_a_trigger_is_on(self):
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills

        sync_skills()
        self.never_written()
        self.switch_on_directly("flow_stock_exceptions")

        frappe.get_doc(
            {
                "doctype": "Flow Model",
                "title": "FAC agents first model with a trigger",
                "model_id": "openai/gpt-4o",
                "enabled": 1,
            }
        ).insert(ignore_permissions=True)

        self.assertTrue(frappe.db.exists("Flow Agent", FOLLOW_UPS))

    def test_a_site_whose_follow_ups_is_intentionally_absent_is_not_synced_on_every_model(self):
        from frappe_assistant_core.flow.agents import on_new_model

        self.migrate()
        self.assertFalse(frappe.db.exists("Flow Agent", FOLLOW_UPS))

        with patch("frappe_assistant_core.flow.agents.sync_agents") as synced:
            on_new_model(frappe._dict(embedding=0, enabled=1))

        synced.assert_not_called()

    # -- triggers -----------------------------------------------------------------------

    def switch(self, field: str, value: int):
        """What a System Manager does in FAC Chat Settings' Flow tab."""
        settings = frappe.get_doc("FAC Chat Settings")
        settings.set(field, value)
        settings.save()

    @NEEDS_ERPNEXT
    def test_no_trigger_is_in_flow_until_an_admin_switches_it_on(self):
        self.migrate()

        self.assertFalse(frappe.db.exists("Flow Trigger", OVERDUE))
        self.assertFalse(frappe.db.exists("Flow Trigger", STOCK))

    @NEEDS_ERPNEXT
    def test_switching_a_trigger_on_puts_it_in_flow_as_that_admin_and_off_takes_it_out(self):
        self.migrate()
        admin = self.system_manager()
        frappe.set_user(admin)
        self.switch("flow_overdue_invoices", 1)
        frappe.set_user("Administrator")

        trigger = frappe.db.get_value(
            "Flow Trigger",
            OVERDUE,
            ["enabled", "agent", "event", "cron_expression", "run_as", "prompt_template"],
            as_dict=True,
        )
        self.assertEqual(
            (trigger.enabled, trigger.agent, trigger.event, trigger.cron_expression, trigger.run_as),
            (1, FOLLOW_UPS, "Scheduled", "0 9 * * 1-5", admin),
        )
        self.assertIn("assign_follow_up", trigger.prompt_template)
        self.assertFalse(frappe.db.exists("Flow Trigger", STOCK))
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 1)

        self.switch("flow_overdue_invoices", 0)
        self.assertFalse(frappe.db.exists("Flow Trigger", OVERDUE))
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 0)

    @NEEDS_ERPNEXT
    def test_follow_ups_stays_while_one_trigger_is_on_and_comes_back_on_the_next_switch(self):
        self.migrate()
        self.switch("flow_overdue_invoices", 1)
        self.switch("flow_stock_exceptions", 1)

        self.switch("flow_overdue_invoices", 0)
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 1)
        self.switch("flow_stock_exceptions", 0)
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 0)

        self.switch("flow_stock_exceptions", 1)
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 1)
        self.assertTrue(frappe.db.exists("Flow Trigger", STOCK))

    def test_a_site_that_had_follow_ups_before_it_was_opt_in_loses_it_at_migrate(self):
        from frappe_assistant_core.flow.agents import follow_ups

        self.migrate()
        # An update on a site installed before this change: Flow wrote the agent then, enabled.
        follow_ups().sync()
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 1)

        self.migrate()
        retire_follow_ups()

        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 0)
        self.assertTrue(frappe.db.exists("Flow Agent", FAC_AGENT_DOC))
        retire_follow_ups()
        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 0)

    def test_migrate_leaves_follow_ups_alone_while_a_trigger_is_on(self):
        from frappe_assistant_core.flow.agents import follow_ups

        self.switch_on_directly("flow_stock_exceptions")
        follow_ups().sync()

        retire_follow_ups()

        self.assertEqual(frappe.db.get_value("Flow Agent", FOLLOW_UPS, "enabled"), 1)

    def test_retiring_follow_ups_on_a_site_that_never_had_it_does_nothing(self):
        self.never_written()

        retire_follow_ups()

        self.assertFalse(frappe.db.exists("Flow Agent", FOLLOW_UPS))

    @NEEDS_ERPNEXT
    def test_a_trigger_switched_on_stays_through_migrate(self):
        self.migrate()
        self.switch("flow_stock_exceptions", 1)

        self.migrate()

        self.assertTrue(frappe.db.exists("Flow Trigger", STOCK))

    @NEEDS_ERPNEXT
    def test_a_trigger_with_nobody_to_run_as_is_not_in_flow(self):
        from frappe.flow.lib.trigger import sync_triggers

        self.migrate()
        self.switch("flow_stock_exceptions", 1)
        # Runs As emptied outside the form (a patch, an import): Flow would run it as Administrator.
        frappe.db.set_single_value("FAC Chat Settings", "flow_triggers_run_as", None)

        sync_triggers()

        self.assertFalse(frappe.db.exists("Flow Trigger", STOCK))

    @NEEDS_ERPNEXT
    def test_only_an_admin_who_can_read_its_records_can_switch_a_trigger_on(self):
        frappe.set_user(self.system_manager("Stock User"))

        with self.assertRaises(frappe.ValidationError):
            self.switch("flow_overdue_invoices", 1)

    @NEEDS_ERPNEXT
    def test_the_flow_page_switches_a_trigger_as_the_admin_who_pressed_it(self):
        self.migrate()
        admin = self.system_manager()
        frappe.set_user(admin)
        states = set_flow_trigger("flow_stock_exceptions", True)
        frappe.set_user("Administrator")

        self.assertEqual(states, {"flow_overdue_invoices": False, "flow_stock_exceptions": True})
        self.assertEqual(frappe.db.get_value("Flow Trigger", STOCK, "run_as"), admin)

        self.assertFalse(set_flow_trigger("flow_stock_exceptions", False)["flow_stock_exceptions"])
        self.assertFalse(frappe.db.exists("Flow Trigger", STOCK))

    def test_the_flow_page_switches_triggers_and_nothing_else(self):
        with self.assertRaisesRegex(frappe.ValidationError, "no Flow trigger called"):
            set_flow_trigger("flow_triggers_run_as", True)

    def test_only_a_system_manager_may_switch_a_trigger_from_the_flow_page(self):
        frappe.set_user("Guest")
        # Refused before the settings are opened: saving them would refuse Guest too, but later.
        with patch("frappe.get_doc") as get_doc, self.assertRaises(frappe.PermissionError):
            set_flow_trigger("flow_stock_exceptions", True)
        get_doc.assert_not_called()

    def test_a_trigger_cannot_be_switched_on_without_flow(self):
        # Frappe v15, or v16 before Flow: the tab is hidden, but the field can still be saved.
        with patch("frappe_assistant_core.flow.triggers.flow_installed", return_value=False):
            with self.assertRaises(frappe.ValidationError):
                self.switch("flow_stock_exceptions", 1)

    @NEEDS_ERPNEXT
    def test_without_a_model_the_admin_hears_the_trigger_waits(self):
        # A site with Flow but no model: FAC's agents could never be written.
        self.never_written()
        frappe.clear_messages()

        with patch("frappe_assistant_core.flow.agents.ASSISTANT_AGENT_NAME", "frappe/No Such Agent"):
            self.switch("flow_stock_exceptions", 1)

        self.assertFalse(frappe.db.exists("Flow Trigger", STOCK))
        self.assertIn(
            "Flow has no model yet, so the trigger starts once it has one.",
            [message.get("message") for message in frappe.message_log],
        )


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
@NEEDS_ERPNEXT
class TestFollowUpTools(FlowAgentsTestCase):
    """The Follow-ups agent's tools, called as a trigger's run calls them: in a chat that
    approves everything, as the System Manager who switched the trigger on."""

    def setUp(self):
        super().setUp()
        from frappe_assistant_core.flow.agents import follow_ups

        follow_ups().sync()
        self.admin = self.system_manager()
        self.tag = frappe.generate_hash(length=6)
        session = frappe.get_doc(
            {"doctype": "Flow Session", "agent": FOLLOW_UPS, "approval_mode": "Auto-approve"}
        ).insert(ignore_permissions=True)
        frappe.db.set_value("Flow Session", session.name, "owner", self.admin, update_modified=False)
        self.session = session.name

    def run_tool(self, tool: str, arguments: dict | None = None) -> dict:
        from frappe.flow.daemon.callback import tool_callback
        from frappe.flow.tools.builtins import tool_call_name

        return tool_callback(self.session, tool_call_name(f"{APP}/{tool}"), arguments or {}, mode="execute")

    def desk_user(self, enabled: int = 1, role: str = "Accounts User") -> str:
        user = frappe.get_doc(
            {
                "doctype": "User",
                "email": f"flow-sales-{frappe.generate_hash(length=6)}@example.invalid",
                "first_name": "Sales",
                "send_welcome_email": 0,
                "roles": [{"role": role}],
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("User", user.name, "enabled", enabled)
        return user.name

    def invoice(self, due: str, outstanding: float, owner: str, company: str = "FAC FU Company") -> str:
        """A submitted invoice still unpaid after its due date, as ERPNext leaves one. Written
        straight to the table: the tools read only these fields, and a full ERPNext invoice needs
        a company's accounts this test doesn't own."""
        doc = frappe.get_doc(
            {
                "doctype": "Sales Invoice",
                "name": f"FAC-FU-{frappe.generate_hash(length=8)}",
                "customer": f"FAC Follow-up {self.tag}",
                "customer_name": f"FAC Follow-up {self.tag}",
                "posting_date": due,
                "due_date": due,
                "outstanding_amount": outstanding,
                "grand_total": outstanding,
                "company": company,
                "currency": "INR",
                "docstatus": 1,
            }
        )
        doc.db_insert()
        # db_insert writes the session user as owner; the invoice's creator is someone else.
        frappe.db.set_value("Sales Invoice", doc.name, "owner", owner, update_modified=False)
        return doc.name

    def assert_reads_well_in_desk(self, description: str, title: str):
        # Desk's editor merges header cells into one, and titles a ToDo with its text, tags stripped.
        self.assertNotIn("<th", description)
        self.assertIn("<td><strong>", description)
        self.assertTrue(strip_html(description).startswith(f"{title}\n"), strip_html(description)[:200])

    def ours(self) -> list[dict]:
        reply = self.run_tool("overdue_invoices")
        self.assertFalse(reply["is_error"], reply)
        return [row for row in json.loads(reply["content"]) if row["customer"] == f"FAC Follow-up {self.tag}"]

    def test_each_customer_is_listed_once_by_its_oldest_overdue_invoice(self):
        seller = self.desk_user()
        # Due long ago, so they come first whatever else the site has overdue.
        oldest = self.invoice("2001-01-01", 1000, seller)
        newer = self.invoice("2001-02-01", 500, seller)
        self.invoice("2001-01-15", 0, seller)  # paid
        self.invoice(add_days(today(), 5), 200, seller)  # not due yet

        (customer,) = self.ours()

        self.assertEqual(customer["invoice"], oldest)
        self.assertEqual([row["invoice"] for row in customer["invoices"]], [oldest, newer])

    def test_the_follow_up_goes_to_whoever_made_the_invoice_with_the_amounts_and_the_draft(self):
        seller = self.desk_user()
        oldest = self.invoice("2001-01-01", 1000, seller)
        newer = self.invoice("2001-02-01", 500, seller)

        reply = self.run_tool("assign_follow_up", {"invoice": oldest, "reminder": "<b>Please</b> pay."})

        self.assertFalse(reply["is_error"], reply)
        todo = frappe.get_all(
            "ToDo",
            filters={"reference_type": "Sales Invoice", "reference_name": oldest, "status": "Open"},
            fields=["allocated_to", "description"],
        )
        self.assertEqual([row.allocated_to for row in todo], [seller])
        self.assertIn(newer, todo[0].description)
        self.assertIn("&lt;b&gt;Please&lt;/b&gt; pay.", todo[0].description)
        from frappe_assistant_core.flow.followups import OVERDUE_PREFIX

        self.assert_reads_well_in_desk(todo[0].description, f"{OVERDUE_PREFIX} FAC Follow-up {self.tag}")
        self.assertEqual(self.ours(), [])  # followed up: not listed again

    def test_an_invoice_by_someone_who_left_goes_to_the_admin_the_trigger_runs_as(self):
        oldest = self.invoice("2001-01-01", 1000, self.desk_user(enabled=0))

        self.run_tool("assign_follow_up", {"invoice": oldest, "reminder": "Please pay."})

        self.assertEqual(
            frappe.db.get_value("ToDo", {"reference_name": oldest, "status": "Open"}, "allocated_to"),
            self.admin,
        )

    def test_a_creator_who_cant_read_an_invoice_listed_doesnt_get_the_follow_up(self):
        seller = self.desk_user(role="Stock User")
        self.assertFalse(frappe.has_permission("Sales Invoice", "read", user=seller))
        oldest = self.invoice("2001-01-01", 1000, seller)

        self.run_tool("assign_follow_up", {"invoice": oldest, "reminder": "Please pay."})

        self.assertEqual(
            frappe.db.get_value("ToDo", {"reference_name": oldest, "status": "Open"}, "allocated_to"),
            self.admin,
        )
        self.assertFalse(frappe.db.exists("DocShare", {"share_name": oldest, "user": seller}))

    def test_each_company_follows_up_its_own_invoices(self):
        seller = self.desk_user()
        first = self.invoice("2001-01-01", 1000, seller, company="FAC FU North")
        second = self.invoice("2001-02-01", 500, seller, company="FAC FU South")

        listed = self.ours()

        self.assertEqual(sorted(row["invoice"] for row in listed), sorted([first, second]))
        self.assertEqual([len(row["invoices"]) for row in listed], [1, 1])

    def test_a_todo_someone_else_wrote_does_not_hide_the_customer(self):
        oldest = self.invoice("2001-01-01", 1000, self.desk_user())
        # Anyone may write a ToDo on an invoice, in any words.
        todo = frappe.get_doc(
            {
                "doctype": "ToDo",
                "allocated_to": "Administrator",
                "reference_type": "Sales Invoice",
                "reference_name": oldest,
                "description": "Overdue invoice follow-up: done by hand",
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("ToDo", todo.name, "owner", self.desk_user(), update_modified=False)

        self.assertEqual([row["invoice"] for row in self.ours()], [oldest])

    def test_no_follow_up_on_an_invoice_the_list_did_not_give(self):
        seller = self.desk_user()
        self.invoice("2001-01-01", 1000, seller)
        newer = self.invoice("2001-02-01", 500, seller)

        # Whatever the model is talked into, it can't pick another record (or person).
        reply = self.run_tool("assign_follow_up", {"invoice": newer, "reminder": "x"})

        self.assertTrue(reply["is_error"])
        self.assertIn("not the oldest overdue invoice", reply["content"])

    def test_stock_exceptions_go_to_the_admin_in_one_todo(self):
        item, warehouse = f"FAC-FU-ITEM-{self.tag}", f"FAC FU Store {self.tag}"
        # Stock below zero, as ERPNext allows with negative stock switched on.
        frappe.get_doc(
            {
                "doctype": "Bin",
                "item_code": item,
                "warehouse": warehouse,
                "actual_qty": -3,
                "projected_qty": -3,
            }
        ).db_insert()

        listed = json.loads(self.run_tool("stock_exceptions")["content"])
        reply = self.run_tool("assign_stock_exceptions", {"summary": "Fix the store first."})

        self.assertIn({"item": item, "warehouse": warehouse, "quantity": -3.0}, listed)
        self.assertFalse(reply["is_error"], reply)
        description = frappe.db.get_value(
            "ToDo",
            {"allocated_to": self.admin, "status": "Open", "description": ["like", f"%{item}%"]},
            "description",
        )
        self.assertIn("Fix the store first.", description)
        from frappe_assistant_core.flow.followups import STOCK_PREFIX

        self.assert_reads_well_in_desk(description, f"{STOCK_PREFIX} Fix the store first.")

    def test_the_approval_cards_ask_in_words(self):
        from frappe.flow.daemon.callback import confirm_prompt

        tools = {t.name: t for t in frappe.get_doc("Flow Agent", FOLLOW_UPS).client_tools(self.session)}
        for name, arguments, words in (
            ("assign_follow_up", {"invoice": "SINV-1", "reminder": "Café bill: ₹500"}, "SINV-1"),
            ("assign_stock_exceptions", {"summary": "Café store is short."}, "stock exceptions"),
        ):
            with self.subTest(tool=name):
                tool = next(t for key, t in tools.items() if key.endswith(name))
                card = confirm_prompt(tool, arguments)
                self.assertIn(words, card)
                self.assertIn("Café", card)
                self.assertNotIn("{", card)

    def test_no_stock_exceptions_assigns_nothing(self):
        # A site with no negative stock and nothing at its reorder level.
        with patch("frappe_assistant_core.flow.followups._stock_exceptions", return_value=[]):
            reply = self.run_tool("assign_stock_exceptions", {"summary": "x"})

        self.assertIn("nothing was assigned", reply["content"])
        self.assertFalse(frappe.db.exists("ToDo", {"allocated_to": self.admin}))


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestFacAgent(FlowAgentsTestCase):
    """The FAC agent: its tools, its place on Flow's Assistant, and the Data Migration agent it replaced."""

    def setUp(self):
        super().setUp()
        self.never_written()

    @staticmethod
    def fac_tools() -> set[str]:
        """The FAC tools on the agent, by FAC's names."""
        tools = [row.tool for row in frappe.get_doc("Flow Agent", FAC_AGENT_DOC).tools]
        return {name.removeprefix(f"{APP}/") for name in tools if name.startswith(f"{APP}/")}

    @staticmethod
    def new_model(title: str) -> str:
        return (
            frappe.get_doc(
                {
                    "doctype": "Flow Model",
                    "title": f"FAC agent test {title}",
                    "model_id": "openai/gpt-4o",
                    "enabled": 1,
                }
            )
            .insert(ignore_permissions=True)
            .name
        )

    def data_migration_from_before(self):
        """The agent earlier FAC versions declared and Flow's sync wrote, enabled, on this site."""
        frappe.get_doc(
            {
                "doctype": "Flow Agent",
                "title": DATA_MIGRATION_DOC,
                "app": APP,
                "is_system_generated": 1,
                "model": self.chat_model(),
                "instructions": "Migrate.",
            }
        ).insert(ignore_permissions=True)

    # -- its tools -----------------------------------------------------------------------

    def test_off_fac_cloud_it_has_the_tools_that_work_without_it(self):
        self.on_fac_cloud(False)

        self.fac_migrate()

        self.assertEqual(
            self.fac_tools(),
            {
                *FLOW_TOOLS["migration"],
                "create_dashboard",
                "create_dashboard_chart",
                "send_email",
                "test_as_user",
                "recent_errors",
                "extract_file_content",
            },
        )
        self.assertNotIn("Helpdesk", frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "description"))

    def test_on_fac_cloud_it_has_the_apps_tools_only_where_the_app_is_installed(self):
        self.on_fac_cloud(True)
        # A site with these apps or without them: the checks FAC's registry makes of the installed apps.
        checks = {
            "frappe_assistant_core.plugins.faco.crm.tool.CrmTool": True,
            "frappe_assistant_core.plugins.faco.helpdesk.tool.HelpdeskTool": False,
            "frappe_assistant_core.plugins.faco.insights.tool.InsightsTool": True,
        }
        for path, installed in checks.items():
            patcher = patch(f"{path}.validate_dependencies", return_value=(installed, None))
            patcher.start()
            self.addCleanup(patcher.stop)

        self.fac_migrate()

        tools = self.fac_tools()
        self.assertLessEqual(set(FLOW_TOOLS["faco"]) - {"reply_to_helpdesk_ticket"}, tools)
        self.assertNotIn("reply_to_helpdesk_ticket", tools)
        self.assertFalse(set(CONNECTED_APP_TOOLS) & {f"{APP}/{name}" for name in tools})

    def test_registering_adds_the_fac_cloud_tools_and_resetting_removes_them(self):
        self.on_fac_cloud(False)
        self.fac_migrate()
        settings = frappe.get_single("FAC Chat Settings")

        settings.registration_status = "Registered"
        settings.save(ignore_permissions=True)
        self.assertIn("generate_document", self.fac_tools())

        settings.registration_status = "Not Registered"
        settings.save(ignore_permissions=True)
        self.assertNotIn("generate_document", self.fac_tools())
        self.assertIn(FAC_AGENT_DOC, self.assistant("sub_agents"))

    # -- on Flow's Assistant ---------------------------------------------------------------

    def assistant_config(self) -> list[dict]:
        """The sub-agents a new Assistant chat gets, as Flow sends them to its server."""
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

        return frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME).subagent_configs(None, {})

    def test_the_assistant_can_hand_work_to_it_after_each_migrate(self):
        self.fac_migrate()
        self.assertEqual(self.assistant("sub_agents"), [FAC_AGENT_DOC])

        # Flow's own rebuild drops it; FAC's hook adds it back.
        self.migrate()
        self.assertEqual(self.assistant("sub_agents"), [])
        self.fac_migrate()

        self.assertEqual(self.assistant("sub_agents"), [FAC_AGENT_DOC])
        (config,) = self.assistant_config()
        self.assertEqual(config["name"], FAC_AGENT_DOC)
        self.assertIn("import data", config["description"])
        names = {tool["function"]["name"] for tool in config["client_tools"]}
        self.assertLessEqual({f"{APP}__start_import", f"{APP}__send_email", "load_skill"}, names)
        self.assertIn(f"{APP}__send_email", config["confirm_tools"])

    def test_a_tool_it_runs_for_the_assistant_asks_a_person_as_in_its_own_chat(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.daemon.callback import tool_callback

        self.fac_migrate()
        chat = frappe.get_doc({"doctype": "Flow Session", "agent": ASSISTANT_AGENT_NAME}).insert(
            ignore_permissions=True
        )
        email = {"recipients": ["ops@example.invalid"], "subject": "Stock", "message": "Hi"}

        # What the Flow server sends for a sub-agent's call: the session is the Assistant's.
        asked = tool_callback(
            chat.name,
            f"{APP}__send_email",
            email,
            mode="confirm",
            user_context={"agent": FAC_AGENT_DOC},
        )

        self.assertIn("prompt", asked)
        self.assertTrue(asked["needs_user"])

    def test_a_sites_first_model_puts_it_on_the_assistant_at_once(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills

        sync_skills()
        # A new site: Flow wrote no Assistant yet, so its own hook writes one for the first model.
        frappe.db.delete("Flow Agent Sub Agent", {"parent": ASSISTANT_AGENT_NAME})
        frappe.db.delete("Flow Agent", {"name": ASSISTANT_AGENT_NAME})

        model = self.new_model("first")

        self.assertEqual(self.assistant("sub_agents"), [FAC_AGENT_DOC])
        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), model)

    def test_an_admins_disable_stands_and_the_assistant_still_chats(self):
        self.fac_migrate()
        # The switch on the agent's form in Desk.
        agent = frappe.get_doc("Flow Agent", FAC_AGENT_DOC)
        agent.enabled = 0
        agent.save()

        self.fac_migrate()

        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "enabled"), 0)
        self.assertEqual(self.assistant_config(), [])

    def test_disabling_its_model_moves_it_to_the_assistants(self):
        old, new = self.new_model("old"), self.new_model("new")
        self.assistant_on(old)
        self.never_written()
        self.fac_migrate()
        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), old)
        self.assistant_on(new)

        model = frappe.get_doc("Flow Model", old)
        model.enabled = 0
        model.save()

        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), new)
        self.assertEqual(len(self.assistant_config()), 1)

    def test_it_follows_the_assistant_off_a_model_disabled_while_it_was_the_only_one(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

        old, new = self.new_model("old"), self.new_model("new")
        self.assistant_on(old)
        self.never_written()
        self.fac_migrate()
        # An admin switched the site's models off one by one, this one last.
        frappe.db.set_value("Flow Model", {"name": ["!=", old]}, "enabled", 0)
        model = frappe.get_doc("Flow Model", old)
        model.enabled = 0
        model.save()
        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), old)

        # Flow's setup writes the switch straight to the table when a model is added again.
        frappe.db.set_value("Flow Model", new, "enabled", 1)
        assistant = frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME)
        assistant.model = new
        assistant.save()

        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), new)

    def test_a_model_the_admin_picked_for_it_stays(self):
        self.fac_migrate()
        picked = self.new_model("picked")
        agent = frappe.get_doc("Flow Agent", FAC_AGENT_DOC)
        agent.model = picked
        agent.save()

        self.fac_migrate()

        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "model"), picked)

    # -- Data Migration, which it replaced -----------------------------------------------------

    def test_migrate_disables_data_migration_and_keeps_its_chats(self):
        self.data_migration_from_before()
        chat = frappe.get_doc({"doctype": "Flow Session", "agent": DATA_MIGRATION_DOC}).insert(
            ignore_permissions=True
        )

        for _migrate in range(2):
            self.fac_migrate()
            self.assertEqual(frappe.db.get_value("Flow Agent", DATA_MIGRATION_DOC, "enabled"), 0)

        self.assertTrue(frappe.db.exists("Flow Session", chat.name))
        self.assertEqual(frappe.db.get_value("Flow Agent", FAC_AGENT_DOC, "enabled"), 1)

    def test_data_migration_stays_until_the_fac_agent_is_written(self):
        # Flow skips an app's agent it can't write, such as while the Assistant has no model.
        self.data_migration_from_before()

        retire_data_migration()

        self.assertEqual(frappe.db.get_value("Flow Agent", DATA_MIGRATION_DOC, "enabled"), 1)


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestConnectedAppsOnTheAssistant(FlowAgentsTestCase):
    def test_fac_adds_its_part_back_after_each_reset_flow_makes(self):
        path = "frappe_assistant_core.flow.assistant.sync_assistant"
        for hook in ("after_migrate", "after_app_install", "after_app_uninstall"):
            # Frappe runs its own hooks, Flow's resets among them, before any other app's.
            self.assertIn(path, frappe.get_hooks(hook, app_name=APP), hook)

    def test_a_site_on_fac_cloud_gets_them_on_the_assistant_at_migrate(self):
        self.on_fac_cloud(True)

        self.fac_migrate()

        tools = self.assistant("tools")
        self.assertLessEqual(set(CONNECTED_APP_TOOLS), set(tools))
        self.assertIn("frappe/read_records", tools)  # Flow's own stay

    def test_a_site_off_fac_cloud_does_not(self):
        self.on_fac_cloud(False)

        self.fac_migrate()

        self.assertFalse(set(CONNECTED_APP_TOOLS) & set(self.assistant("tools")))

    def test_registering_adds_them_and_resetting_removes_them(self):
        self.on_fac_cloud(False)
        self.fac_migrate()
        settings = frappe.get_single("FAC Chat Settings")

        settings.registration_status = "Registered"
        settings.save(ignore_permissions=True)
        self.assertLessEqual(set(CONNECTED_APP_TOOLS), set(self.assistant("tools")))

        settings.registration_status = "Not Registered"
        settings.save(ignore_permissions=True)
        self.assertFalse(set(CONNECTED_APP_TOOLS) & set(self.assistant("tools")))

    def test_the_assistant_flow_writes_for_a_first_model_gets_them(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

        self.on_fac_cloud(True)
        self.fac_migrate()
        # A site whose Assistant lost its model: Flow rewrites the Assistant for the next model added.
        frappe.db.set_value("Flow Agent", ASSISTANT_AGENT_NAME, "model", None)

        frappe.get_doc(
            {
                "doctype": "Flow Model",
                "title": f"FAC first model {self.tag}",
                "model_id": "openai/gpt-4o-mini",
                "enabled": 1,
            }
        ).insert(ignore_permissions=True)

        self.assertLessEqual(set(CONNECTED_APP_TOOLS), set(self.assistant("tools")))

    def setUp(self):
        super().setUp()
        self.tag = frappe.generate_hash(length=6)


def unfenced(result: dict) -> dict:
    """A model reads the file's own text between FAC's fence tags; the import helpers want it parsed."""
    values = {}
    for key, value in result.items():
        fenced = FENCE.match(value) if isinstance(value, str) else None
        if fenced:
            try:
                value = json.loads(fenced.group(1))
            except ValueError:
                value = fenced.group(1)
        values[key] = value
    return values


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
@unittest.skipUnless("erpnext" in frappe.get_installed_apps(), "needs ERPNext's Customer")
class TestFacAgentImports(ImportRunCase):
    """An import end to end in a chat with the FAC agent, each step through Flow's
    own tool callback as the Flow server makes it."""

    def setUp(self):
        super().setUp()
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills
        from frappe.flow.lib.agent import sync_tools

        from frappe_assistant_core.flow.agents import fac

        sync_skills()
        sync_tools()
        FlowAgentsTestCase.assistant_on(FlowChatTestCase.chat_model())
        fac().sync()
        session = frappe.get_doc({"doctype": "Flow Session", "agent": FAC_AGENT_DOC}).insert(
            ignore_permissions=True
        )
        self.flow_session = session.name

    def _run(self, tool_name, arguments):
        from frappe.flow.daemon.callback import tool_callback
        from frappe.flow.tools.builtins import tool_call_name

        reply = tool_callback(
            self.flow_session, tool_call_name(f"{APP}/{tool_name}"), arguments, mode="execute"
        )
        # Flow gets a result as its JSON and a failure as its message: back to FAC's own shape.
        if reply.get("is_error"):
            return {"success": False, "result": {"error": reply["content"]}}
        return {"success": True, "result": unfenced(json.loads(reply["content"]))}

    def test_the_agent_imports_a_file_end_to_end(self):
        names = self._names()
        session, checked = self._ready_session()

        with self._each_row_commits():
            imported = self._import(session, checked)

        self.assertTrue(imported["success"], imported)
        self.assertEqual(self._imported(), {names["alpha"], names["gamma"], names["delta"]})
