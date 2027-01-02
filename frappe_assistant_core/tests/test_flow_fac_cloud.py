"""Use FAC Cloud in Flow with one click (frappe_assistant_core/flow/fac_cloud.py, #35737).

Only the network is stood in for: the FAC Cloud client, and Flow's own checks that
call the server (its models list and a one-message ping per model). Flow's own
setup functions write the provider, models, Helper Model and Assistant as they do
when an admin connects a server in Flow.
"""

import unittest
from unittest.mock import MagicMock, patch

import frappe
from assistant_runtime_sdk import ARAPIError, ARConnectionError
from frappe.tests.utils import FrappeTestCase
from frappe.utils import add_days, today

from frappe_assistant_core.flow import fac_cloud, flow_installed
from frappe_assistant_core.flow.assistant import DATA_MIGRATION_DOC, FAC_AGENT_DOC
from frappe_assistant_core.flow.triggers import AGENT_DOC as FOLLOW_UPS_DOC
from frappe_assistant_core.flow.triggers import switches

FAC_AGENTS = (FAC_AGENT_DOC, FOLLOW_UPS_DOC, DATA_MIGRATION_DOC)
CHAT, HELPER = "autopilot", "autopilot-lite"


def fac_cloud_v1() -> str:
    from frappe_assistant_core.chat.cloud_url import get_fac_cloud_url

    return get_fac_cloud_url().rstrip("/") + "/v1"


@unittest.skipUnless(flow_installed(), "needs Frappe Flow (v16.60+)")
class TestFacCloudInFlow(FrappeTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        # Each test starts from the site's own Flow setup, whatever it has.
        frappe.db.savepoint("flow_fac_cloud_test")
        self.addCleanup(frappe.db.rollback, save_point="flow_fac_cloud_test")
        self.client = MagicMock()
        self.client.create_flow_key.return_value = {
            "key": "fac_live_test-key",
            "key_prefix": "fac_live_tes",
            # The platform's own idea of its address may differ from the one this site calls.
            "base_url": "https://elsewhere.example/v1",
            "auto_model": CHAT,
            "fast_model": HELPER,
        }
        self.client.revoke_flow_key.return_value = {"revoked": 1}
        self.refused = set()
        for target, kwargs in (
            (
                "frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client",
                {"return_value": self.client},
            ),
            # Flow asks the server for its models list before saving the provider.
            ("frappe.flow.api.setup.requests.get", {}),
            # Flow sends each model one message before saving it.
            ("frappe.flow.api.setup._check", {"side_effect": self._check}),
        ):
            patcher = patch(target, **kwargs)
            patcher.start()
            self.addCleanup(patcher.stop)
        # fac_cloud on Frappe v16.68+, custom_openai before it.
        self.provider = fac_cloud._new_provider()

    def tearDown(self):
        frappe.set_user("Administrator")
        super().tearDown()

    def _check(self, model_id, *_args, **_kwargs):
        if model_id.partition("/")[2] in self.refused:
            return {"ok": False, "reason": "not_offered", "message": "FAC Cloud doesn't offer this model."}
        return None

    def only_fac_cloud_models(self):
        """A site whose only chat models are FAC Cloud's."""
        # Picked with get_all, whose filter also takes a model with no provider (set_value's
        # update does not). Another test may have committed one.
        others = frappe.get_all("Flow Model", filters={"provider": ["!=", self.provider]}, pluck="name")
        frappe.db.set_value("Flow Model", {"name": ["in", others]}, "enabled", 0)

    def our_models(self):
        """FAC Cloud's model names in Flow, which stores them as <provider>/<model>."""
        ids = frappe.get_all("Flow Model", filters={"provider": self.provider}, pluck="model_id")
        return [model_id.removeprefix(f"{self.provider}/") for model_id in ids]

    def assistant_model(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

        return frappe.db.get_value("Flow Agent", ASSISTANT_AGENT_NAME, "model")

    def other_model(self) -> str:
        """A model the site connected itself: what the Assistant can move to."""
        if not frappe.db.exists("Flow Provider", "openai"):
            frappe.get_doc({"doctype": "Flow Provider", "provider": "openai", "api_key": "sk-test"}).insert()
        return (
            frappe.get_doc(
                {
                    "doctype": "Flow Model",
                    "title": "Own GPT",
                    "provider": "openai",
                    "model_id": "gpt-4o",
                    "enabled": 1,
                }
            )
            .insert()
            .name
        )

    @staticmethod
    def fac_agent_models() -> dict[str, str]:
        """The model of each of FAC's agents on the site."""
        return dict(
            frappe.get_all(
                "Flow Agent",
                filters={"name": ["like", "frappe_assistant_core/%"]},
                fields=["name", "model"],
                as_list=True,
            )
        )

    @staticmethod
    def data_migration_from_before(model: str):
        """The agent earlier FAC versions installed, as migrate leaves it now: disabled."""
        frappe.get_doc(
            {
                "doctype": "Flow Agent",
                "title": DATA_MIGRATION_DOC,
                "app": "frappe_assistant_core",
                "is_system_generated": 1,
                "model": model,
                "instructions": "Migrate.",
                "enabled": 0,
            }
        ).insert(ignore_permissions=True)

    def an_agent_on(self, model: str, title: str = "Stock Helper") -> str:
        """An agent of the site's own on `model`: Flow won't delete a model one names."""
        return (
            frappe.get_doc({"doctype": "Flow Agent", "title": title, "model": model, "instructions": "Help."})
            .insert()
            .name
        )

    @staticmethod
    def a_chat_with_runs(agent: str, count: int) -> list[str]:
        """A chat of `agent` with `count` runs, saved as Flow's new_session and chat() save them,
        without the calls to its flow server. The session copies its agent's model on insert."""
        session = frappe.get_doc({"doctype": "Flow Session", "agent": agent}).insert(ignore_permissions=True)
        run = {"doctype": "Flow Run", "session": session.name, "input": "Hi", "status": "Running"}
        return [frappe.get_doc(run).insert(ignore_permissions=True).name for _ in range(count)]

    @staticmethod
    def set_chat_model(run: str, model: str | None):
        """Set the model on the chat of `run`. An admin does this by saving the chat in Desk,
        which also tells Flow's server, so only the column is written here."""
        session = frappe.db.get_value("Flow Run", run, "session")
        frappe.db.set_value("Flow Session", session, "model", model)

    def test_one_click_puts_fac_cloud_in_flow(self):
        result = fac_cloud.use_fac_cloud_in_flow()
        provider = frappe.get_doc("Flow Provider", self.provider)
        self.assertEqual(provider.base_url, fac_cloud_v1())
        self.assertEqual(provider.get_password("api_key"), "fac_live_test-key")
        self.assertCountEqual(self.our_models(), [CHAT, HELPER])
        self.assertEqual(frappe.db.get_single_value("Flow Settings", "small_model"), result["helper_model"])
        self.assertEqual(self.assistant_model(), result["chat_model"])
        self.assertEqual(
            frappe.db.get_value("Flow Model", result["chat_model"], "model_id"),
            f"{self.provider}/{CHAT}",
        )

    def test_the_assistant_moves_to_fac_cloud_on_a_site_that_already_chats(self):
        self.other_model()
        self.assertIsNotNone(self.assistant_model())
        result = fac_cloud.use_fac_cloud_in_flow()
        self.assertEqual(self.assistant_model(), result["chat_model"])

    def test_fac_agents_follow_the_assistant_onto_fac_cloud(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills
        from frappe.flow.lib.agent import sync_agents

        # A site that chats on its own model: migrate writes FAC's agents on the Assistant's model.
        # Follow-ups is written only while a trigger is on; production switches one on in FAC Chat
        # Settings' Flow tab, and the agent only reads the switch.
        frappe.db.set_single_value("FAC Chat Settings", "flow_stock_exceptions", 1)
        sync_skills()
        own = self.other_model()
        frappe.db.set_value("Flow Agent", ASSISTANT_AGENT_NAME, "model", own)
        for agent in frappe.get_all("Flow Agent", filters={"name": ["like", "frappe_assistant_core/%"]}):
            frappe.delete_doc("Flow Agent", agent.name, ignore_permissions=True, force=True)
        sync_agents()
        self.data_migration_from_before(own)
        self.assertEqual(self.fac_agent_models(), dict.fromkeys(FAC_AGENTS, own))

        result = fac_cloud.use_fac_cloud_in_flow()
        self.assertEqual(self.fac_agent_models(), dict.fromkeys(FAC_AGENTS, result["chat_model"]))

        # The retired agent too, or Flow would refuse to delete FAC Cloud's model.
        fac_cloud.stop_using_fac_cloud_in_flow()
        self.assertNotIn(result["chat_model"], self.fac_agent_models().values())
        self.assertFalse(frappe.db.exists("Flow Provider", self.provider))

    def own_server(self):
        """A server of the site's own under the name earlier Flow gives every such server."""
        frappe.get_doc(
            {
                "doctype": "Flow Provider",
                "provider": fac_cloud.LEGACY_PROVIDER,
                "base_url": "http://llm.example.internal/v1",
            }
        ).insert()

    def test_a_site_with_its_own_server_is_left_alone(self):
        self.own_server()
        if fac_cloud._flow_names_servers():
            # v16.68+: FAC Cloud has its own name, so it is connected beside the site's server.
            fac_cloud.use_fac_cloud_in_flow()
            self.assertTrue(fac_cloud.get_flow_status()["using_fac_cloud"])
            self.assertFalse(fac_cloud.get_flow_status()["other_server"])
        else:
            # Earlier Flow has one name for both: FAC Cloud would take the site's server.
            with self.assertRaises(frappe.ValidationError):
                fac_cloud.use_fac_cloud_in_flow()
            self.client.create_flow_key.assert_not_called()
            self.assertTrue(fac_cloud.get_flow_status()["other_server"])
        self.assertEqual(
            frappe.db.get_value("Flow Provider", fac_cloud.LEGACY_PROVIDER, "base_url"),
            "http://llm.example.internal/v1",
        )

    def test_a_site_connected_before_frappe_16_68_is_still_recognised(self):
        """Connected as custom_openai on earlier Flow, then upgraded: still FAC Cloud's, and a
        stop takes it out. Connecting again uses the new name."""
        if not fac_cloud._flow_names_servers():
            self.skipTest("needs Frappe v16.68+, which names a server of one's own")
        from frappe.flow.api.setup import add_model

        frappe.get_doc(
            {
                "doctype": "Flow Provider",
                "provider": fac_cloud.LEGACY_PROVIDER,
                "base_url": fac_cloud_v1(),
                "api_key": "fac_live_old-key",
            }
        ).insert()
        old = add_model(fac_cloud.LEGACY_PROVIDER, CHAT, for_chat=True)["name"]
        fac_cloud._set_assistant_model(old)
        self.assertTrue(fac_cloud.get_flow_status()["using_fac_cloud"])
        with self.assertRaisesRegex(frappe.ValidationError, "already uses FAC Cloud"):
            fac_cloud.use_fac_cloud_in_flow()

        self.other_model()
        fac_cloud.stop_using_fac_cloud_in_flow()
        self.assertFalse(frappe.db.exists("Flow Provider", fac_cloud.LEGACY_PROVIDER))
        self.assertFalse(fac_cloud.get_flow_status()["using_fac_cloud"])

        fac_cloud.use_fac_cloud_in_flow()
        self.assertEqual(frappe.db.get_value("Flow Provider", fac_cloud.PROVIDER, "api"), "chat_completions")
        self.assertTrue(fac_cloud.get_flow_status()["using_fac_cloud"])

    def test_a_model_flow_cannot_use_undoes_the_setup_and_revokes_the_key(self):
        self.refused.add(HELPER)
        with self.assertRaises(frappe.ValidationError):
            fac_cloud.use_fac_cloud_in_flow()
        self.client.revoke_flow_key.assert_called_once()
        self.assertFalse(frappe.db.exists("Flow Provider", self.provider))
        self.assertEqual(self.our_models(), [])

    def test_fac_cloud_refusing_shows_its_reason(self):
        self.client.create_flow_key.side_effect = ARAPIError(
            "FAC Cloud's model API is switched off for now. Try again later.", status_code=417
        )
        with self.assertRaisesRegex(frappe.ValidationError, "switched off for now"):
            fac_cloud.use_fac_cloud_in_flow()
        self.assertFalse(frappe.db.exists("Flow Provider", self.provider))

    def test_fac_cloud_out_of_reach_is_said_plainly(self):
        self.client.create_flow_key.side_effect = ARConnectionError("connection refused")
        with self.assertRaisesRegex(frappe.ValidationError, "could not be reached"):
            fac_cloud.use_fac_cloud_in_flow()

    def test_stopping_removes_fac_cloud_and_moves_the_assistant(self):
        fac_cloud.use_fac_cloud_in_flow()
        self.other_model()
        result = fac_cloud.stop_using_fac_cloud_in_flow()
        self.assertEqual(self.assistant_model(), result["assistant_model"])
        self.assertNotEqual(
            frappe.db.get_value("Flow Model", result["assistant_model"], "provider"), self.provider
        )
        self.assertFalse(frappe.db.exists("Flow Provider", self.provider))
        self.assertEqual(self.our_models(), [])
        self.assertFalse(frappe.db.get_single_value("Flow Settings", "small_model"))
        self.client.revoke_flow_key.assert_called_once()

    def test_stopping_on_a_site_whose_first_model_was_fac_clouds_moves_fac_agents_too(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills
        from frappe.flow.lib.agent import sync_tools

        # A new site: Flow's skills and tools are synced at install, and no chat model or FAC agent
        # exists until an admin adds one, so FAC Cloud becomes the site's first model.
        # Follow-ups is written only while a trigger is on; production switches one on in FAC Chat
        # Settings' Flow tab, and the agent only reads the switch.
        frappe.db.set_single_value("FAC Chat Settings", "flow_stock_exceptions", 1)
        sync_skills()
        sync_tools()
        for agent in frappe.get_all("Flow Agent", filters={"name": ["like", "frappe_assistant_core/%"]}):
            frappe.delete_doc("Flow Agent", agent.name, ignore_permissions=True, force=True)
        frappe.db.set_value("Flow Agent", ASSISTANT_AGENT_NAME, "model", None)
        frappe.db.set_value("Flow Model", {}, "enabled", 0)

        fac_cloud.use_fac_cloud_in_flow()
        # Flow Model's after_insert writes FAC's agents on the Assistant's model: FAC Cloud's.
        self.assertEqual(set(self.fac_agent_models()), {FAC_AGENT_DOC, FOLLOW_UPS_DOC})
        other = self.other_model()
        fac_cloud.stop_using_fac_cloud_in_flow()

        self.assertFalse(frappe.db.exists("Flow Provider", self.provider))
        self.assertEqual(self.our_models(), [])
        self.assertEqual(self.fac_agent_models(), dict.fromkeys((FAC_AGENT_DOC, FOLLOW_UPS_DOC), other))

    def test_using_it_again_is_refused_without_a_new_key(self):
        fac_cloud.use_fac_cloud_in_flow()
        with self.assertRaisesRegex(frappe.ValidationError, "already uses FAC Cloud"):
            fac_cloud.use_fac_cloud_in_flow()
        self.client.create_flow_key.assert_called_once()

    def test_stopping_while_an_agent_uses_it_switches_fac_cloud_off(self):
        result = fac_cloud.use_fac_cloud_in_flow()
        self.an_agent_on(result["chat_model"])
        self.other_model()
        fac_cloud.stop_using_fac_cloud_in_flow()
        self.assertEqual(frappe.db.get_value("Flow Provider", self.provider, "enabled"), 0)
        self.assertEqual(
            frappe.get_all("Flow Model", filters={"provider": self.provider}, pluck="enabled"), [0, 0]
        )
        self.client.revoke_flow_key.assert_called_once()
        self.assertFalse(fac_cloud.get_flow_status()["using_fac_cloud"])

    def test_it_can_be_used_again_after_being_switched_off(self):
        result = fac_cloud.use_fac_cloud_in_flow()
        self.an_agent_on(result["chat_model"])
        self.other_model()
        fac_cloud.stop_using_fac_cloud_in_flow()
        fac_cloud.use_fac_cloud_in_flow()
        self.assertTrue(fac_cloud.get_flow_status()["using_fac_cloud"])
        self.assertEqual(
            frappe.get_all("Flow Model", filters={"provider": self.provider}, pluck="enabled"), [1, 1]
        )

    def test_resetting_registration_revokes_the_key_first(self):
        from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME
        from frappe.flow.doctype.flow_skill.flow_skill import sync_skills
        from frappe.flow.lib.agent import sync_agents

        from frappe_assistant_core.chat.api.settings.registration import reset_registration

        # Registration writes this once FAC Cloud verifies the site.
        frappe.db.set_single_value("FAC Chat Settings", "registration_status", "Registered")
        sync_skills()
        sync_agents()
        self.other_model()
        fac_cloud.use_fac_cloud_in_flow()
        self.assertTrue(reset_registration()["success"])
        self.client.revoke_flow_key.assert_called_once()
        self.assertEqual(frappe.db.get_value("Flow Provider", self.provider, "enabled"), 0)
        # The Assistant stays on FAC Cloud's switched-off model, but a chat on another model starts:
        # Flow builds its sub-agents first, and refuses the chat if one is on a disabled model.
        assistant = frappe.get_doc("Flow Agent", ASSISTANT_AGENT_NAME)
        self.assertEqual([c["name"] for c in assistant.subagent_configs(None, {})], [FAC_AGENT_DOC])

    def test_stopping_with_no_other_model_switches_fac_cloud_off(self):
        fac_cloud.use_fac_cloud_in_flow()
        self.only_fac_cloud_models()
        result = fac_cloud.stop_using_fac_cloud_in_flow()
        # Nothing to move to: the Assistant keeps its record of the switched-off model.
        self.assertIsNone(result["assistant_model"])
        self.assertEqual(frappe.db.get_value("Flow Provider", self.provider, "enabled"), 0)
        self.assertEqual(
            frappe.get_all("Flow Model", filters={"provider": self.provider}, pluck="enabled"), [0, 0]
        )
        self.client.revoke_flow_key.assert_called_once()
        self.assertFalse(fac_cloud.get_flow_status()["using_fac_cloud"])

    def test_a_model_added_after_such_a_stop_takes_the_assistant_and_fac_agents(self):
        fac_cloud.use_fac_cloud_in_flow()
        self.only_fac_cloud_models()
        fac_cloud.stop_using_fac_cloud_in_flow()
        own = self.other_model()
        self.assertEqual(self.assistant_model(), own)
        self.assertEqual(self.fac_agent_models()[FAC_AGENT_DOC], own)

    def test_a_model_added_while_flow_uses_fac_cloud_moves_nothing(self):
        result = fac_cloud.use_fac_cloud_in_flow()
        self.other_model()
        self.assertEqual(self.assistant_model(), result["chat_model"])

    def test_it_can_be_used_again_after_stopping_with_no_other_model(self):
        fac_cloud.use_fac_cloud_in_flow()
        self.only_fac_cloud_models()
        fac_cloud.stop_using_fac_cloud_in_flow()
        result = fac_cloud.use_fac_cloud_in_flow()
        self.assertEqual(self.assistant_model(), result["chat_model"])
        self.assertTrue(fac_cloud.get_flow_status()["using_fac_cloud"])

    def test_status_says_whether_flow_uses_fac_cloud(self):
        self.assertEqual(
            fac_cloud.get_flow_status(),
            {
                "flow": True,
                "registered": True,
                "using_fac_cloud": False,
                "other_server": False,
                "models": None,
                "other_model": False,
                "automations": switches(),
            },
        )
        result = fac_cloud.use_fac_cloud_in_flow()
        status = fac_cloud.get_flow_status()
        self.assertTrue(status["using_fac_cloud"])
        # The names Flow gave the models when FAC Cloud was added, as Flow's own pages show them.
        self.assertEqual(
            status["models"],
            {
                "chat": frappe.db.get_value("Flow Model", result["chat_model"], "title"),
                "helper": frappe.db.get_value("Flow Model", result["helper_model"], "title"),
            },
        )
        self.assertTrue(all(status["models"].values()))

    def test_status_says_whether_a_stop_would_leave_flow_a_model(self):
        fac_cloud.use_fac_cloud_in_flow()
        self.only_fac_cloud_models()
        self.assertFalse(fac_cloud.get_flow_status()["other_model"])
        self.other_model()
        self.assertTrue(fac_cloud.get_flow_status()["other_model"])

    def test_only_a_system_manager_may_change_flow(self):
        user = frappe.get_doc(
            {"doctype": "User", "email": "flow-not-admin@example.invalid", "first_name": "Not Admin"}
        ).insert(ignore_permissions=True)
        frappe.set_user(user.name)
        actions = {
            fac_cloud.get_flow_status: (),
            fac_cloud.use_fac_cloud_in_flow: (),
            fac_cloud.stop_using_fac_cloud_in_flow: (),
            fac_cloud.get_flow_runs: (today(), today()),
        }
        for action, args in actions.items():
            with self.subTest(action=action.__name__), self.assertRaises(frappe.PermissionError):
                action(*args)
        self.client.create_flow_key.assert_not_called()

    def test_flow_runs_count_only_fac_cloud_models(self):
        agent = self.an_agent_on(fac_cloud.use_fac_cloud_in_flow()["chat_model"])
        self.a_chat_with_runs(agent, 2)
        self.a_chat_with_runs(self.an_agent_on(self.other_model(), "Own Helper"), 1)
        [old] = self.a_chat_with_runs(agent, 1)
        # Insert stamps creation with now: a site has an older run because it was made then.
        yesterday = f"{add_days(today(), -1)} 23:59:59"
        frappe.db.set_value("Flow Run", old, "creation", yesterday, update_modified=False)

        self.assertEqual(fac_cloud.get_flow_runs(today(), today()), [{"agent": agent, "runs": 2}])

    def test_flow_runs_of_a_chat_without_a_model_count_under_its_agents(self):
        ours = fac_cloud.use_fac_cloud_in_flow()["chat_model"]
        own = self.other_model()
        agent = self.an_agent_on(ours)
        [cleared] = self.a_chat_with_runs(agent, 1)
        [blanked] = self.a_chat_with_runs(agent, 1)
        [switched] = self.a_chat_with_runs(agent, 1)
        [elsewhere] = self.a_chat_with_runs(self.an_agent_on(own, "Own Helper"), 1)
        # A chat whose Model was cleared runs on its agent's; one given another model, on that.
        self.set_chat_model(cleared, None)
        self.set_chat_model(blanked, "")
        self.set_chat_model(switched, own)
        self.set_chat_model(elsewhere, None)

        self.assertEqual(fac_cloud.get_flow_runs(today(), today()), [{"agent": agent, "runs": 2}])

    def test_flow_runs_list_the_busiest_agent_first(self):
        model = fac_cloud.use_fac_cloud_in_flow()["chat_model"]
        # The quieter agent's name sorts first, so ordering by name alone would fail.
        quiet = self.an_agent_on(model, "Accounts Helper")
        busy = self.an_agent_on(model)
        self.a_chat_with_runs(quiet, 1)
        self.a_chat_with_runs(busy, 1)
        self.a_chat_with_runs(busy, 1)

        self.assertEqual(
            fac_cloud.get_flow_runs(today(), today()),
            [{"agent": busy, "runs": 2}, {"agent": quiet, "runs": 1}],
        )

    def test_flow_runs_are_empty_without_fac_cloud_or_flow(self):
        self.assertEqual(fac_cloud.get_flow_runs(today(), today()), [])
        self.a_chat_with_runs(self.an_agent_on(fac_cloud.use_fac_cloud_in_flow()["chat_model"]), 1)
        # Frappe before v16.60 ships no Flow. Patched, as this class only runs where it does.
        with patch.object(fac_cloud, "flow_installed", return_value=False):
            self.assertEqual(fac_cloud.get_flow_runs(today(), today()), [])

    def test_flow_runs_need_both_dates(self):
        with self.assertRaisesRegex(frappe.ValidationError, "are required"):
            fac_cloud.get_flow_runs("", today())

    def test_flow_runs_need_a_system_manager(self):
        frappe.set_user("Guest")
        with self.assertRaises(frappe.PermissionError):
            fac_cloud.get_flow_runs(today(), today())
