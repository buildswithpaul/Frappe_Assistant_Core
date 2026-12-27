# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Use FAC Cloud in Flow with one click (#35737).

FAC Cloud makes a /v1 key for this site's own account, billed to the same
credits as FAC Chat. Flow's own setup functions then save it as Flow's
OpenAI-compatible provider and add the auto model, which Flow's Assistant
chats on, and the fast model, which becomes Flow's Helper Model. FAC keeps
nothing: the key lives only in Flow's provider, and FAC Cloud keeps one such
key per site, so stopping revokes it without FAC knowing its name.

Frappe v16.68 changed how Flow saves a server of one's own: it now needs its own name
and the API it speaks, and "custom_openai" is kept only for servers saved under it
before. So on v16.68+ FAC Cloud is saved as "fac_cloud" (chat completions), and on
earlier v16 as "custom_openai", as before. A site connected before it upgraded keeps
its "custom_openai" server, which is still recognised as FAC Cloud's.
"""

import inspect
from urllib.parse import urlparse

import frappe
from frappe import _
from frappe.query_builder import Order
from frappe.query_builder.functions import Coalesce, Count, NullIf

from frappe_assistant_core.flow import flow_installed
from frappe_assistant_core.flow.assistant import DATA_MIGRATION_DOC, FAC_AGENT_DOC
from frappe_assistant_core.flow.triggers import AGENT_DOC as FOLLOW_UPS_DOC
from frappe_assistant_core.flow.triggers import switches

# FAC Cloud's server in Flow on Frappe v16.68+, which names a server of one's own.
PROVIDER = "fac_cloud"
# What FAC Cloud's /v1 speaks, as Flow v16.68+ asks of such a server.
SERVER_API = "chat_completions"
# The one name earlier Flow saves an OpenAI-compatible server under. v16.68 keeps it
# for servers saved then, so a site connected before it upgraded still has it.
LEGACY_PROVIDER = "custom_openai"
SAVEPOINT = "fac_cloud_in_flow"


@frappe.whitelist(methods=["GET"])
def get_flow_status() -> dict:
    """What FAC Chat Settings shows: whether Flow is here, and whether it uses FAC Cloud."""
    frappe.only_for("System Manager")
    if not flow_installed():
        return {"flow": False}
    server = _flow_server()
    ours = bool(server) and _is_fac_cloud(server.base_url)
    using = ours and bool(server.enabled)
    return {
        "flow": True,
        "registered": _client() is not None,
        "using_fac_cloud": using,
        "other_server": bool(server) and not ours,
        "models": _model_titles() if using else None,
        "other_model": using and bool(_other_model()),
        "automations": switches(),
    }


def _model_titles() -> dict:
    """The names Flow shows for FAC Cloud's models: the Assistant's and the Helper Model."""
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    chat = frappe.db.get_value("Flow Agent", ASSISTANT_AGENT_NAME, "model")
    helper = frappe.db.get_single_value("Flow Settings", "small_model")
    titles = dict(
        frappe.get_all(
            "Flow Model",
            filters={
                "provider": ["in", _our_providers() or [""]],
                "name": ["in", [chat or "", helper or ""]],
            },
            fields=["name", "title"],
            as_list=True,
        )
    )
    return {"chat": titles.get(chat), "helper": titles.get(helper)}


@frappe.whitelist(methods=["GET"])
def get_flow_runs(start_date: str, end_date: str) -> list[dict]:
    """How many runs each Flow agent had on FAC Cloud's models from start_date to end_date,
    both days included, the busiest agent first. Runs only: FAC Cloud bills Flow as one."""
    from frappe_assistant_core.chat.api.analytics import _creation_window

    frappe.only_for("System Manager")
    if not flow_installed():
        return []
    window = _creation_window(start_date, end_date)
    if not window:
        frappe.throw(_("Start date and end date are required."))
    models = _our_models()
    if not models:
        return []

    agent = frappe.qb.DocType("Flow Agent")
    run = frappe.qb.DocType("Flow Run")
    session = frappe.qb.DocType("Flow Session")
    # A chat whose model was cleared runs on its agent's.
    model = Coalesce(NullIf(session.model, ""), agent.model)
    runs = Count(run.name)
    return (
        frappe.qb.from_(run)
        .join(session)
        .on(run.session == session.name)
        .left_join(agent)
        .on(session.agent == agent.name)
        .select(session.agent, runs.as_("runs"))
        .where(model.isin(models) & run.creation.between(*window))
        .groupby(session.agent)
        .orderby(runs, order=Order.desc)
        .orderby(session.agent)
        .run(as_dict=True)
    )


@frappe.whitelist(methods=["POST"])
def use_fac_cloud_in_flow() -> dict:
    """Put FAC Cloud in Flow: Assistant on the auto model, Helper Model on the fast one."""
    frappe.only_for("System Manager")
    client = _require_client()
    server = _flow_server()
    if server and not _is_fac_cloud(server.base_url):
        frappe.throw(
            _(
                "Flow already uses another OpenAI-compatible server ({0}). "
                "Remove it in Flow's model settings first."
            ).format(urlparse(server.base_url).hostname or server.base_url)
        )
    if server and server.enabled:
        # A new key would revoke the one Flow holds.
        frappe.throw(_("Flow already uses FAC Cloud."))

    made = _call(client.create_flow_key)
    frappe.db.savepoint(SAVEPOINT)
    try:
        chat_model, helper_model = _connect(made)
    except Exception:
        # Half a setup is undone, and the key is useless without the provider.
        frappe.db.rollback(save_point=SAVEPOINT)
        _call(client.revoke_flow_key, quiet=True)
        raise
    return {"chat_model": chat_model, "helper_model": helper_model}


@frappe.whitelist(methods=["POST"])
def stop_using_fac_cloud_in_flow() -> dict:
    """Take FAC Cloud out of Flow and revoke its key."""
    frappe.only_for("System Manager")
    client = _require_client()
    server = _flow_server()
    switched_to = None
    if server and _is_fac_cloud(server.base_url):
        switched_to = _move_off_fac_cloud()
        _remove_or_switch_off()
    # Revoked last: if FAC Cloud can't be reached, this throws and the removal is rolled back.
    _call(client.revoke_flow_key)
    return {"assistant_model": switched_to}


def forget_fac_cloud_in_flow() -> None:
    """Before this site's FAC Cloud credentials are cleared: revoke Flow's key while it
    still can, and switch FAC Cloud off in Flow so it can be set up again later."""
    client = _client() if flow_installed() else None
    if not client:
        return
    _call(client.revoke_flow_key, quiet=True)
    server = _flow_server()
    if server and _is_fac_cloud(server.base_url):
        _switch_off()


def _remove_or_switch_off() -> None:
    """Flow won't delete a model a past chat or an agent still names: then FAC Cloud is
    switched off instead, and those records keep their history."""
    from frappe.flow.api.setup import remove_provider

    for provider in _our_providers():
        frappe.db.savepoint(SAVEPOINT)
        try:
            remove_provider(provider)
        except frappe.LinkExistsError:
            frappe.db.rollback(save_point=SAVEPOINT)
            _switch_off()


def _switch_off() -> None:
    for provider in _our_providers():
        frappe.db.set_value("Flow Provider", provider, "enabled", 0)
    for model in _our_models():
        frappe.db.set_value("Flow Model", model, "enabled", 0)


def _connect(made: dict) -> tuple[str, str]:
    from frappe.flow.api.setup import add_model, connect

    provider = _new_provider()
    named = {"api": SERVER_API} if provider == PROVIDER else {}
    connected = connect(provider, made["key"], _v1_url(), **named)
    if not connected.get("ok"):
        frappe.throw(connected.get("message") or _("Flow could not connect to FAC Cloud."))
    chat = _added(add_model(provider, made["auto_model"], for_chat=True))
    helper = _added(add_model(provider, made["fast_model"]))
    frappe.db.set_single_value("Flow Settings", "small_model", helper)
    _set_assistant_model(chat)
    return chat, helper


def _added(result: dict) -> str:
    check = result.get("check") or {}
    if not check.get("ok"):
        frappe.throw(check.get("message") or _("Flow could not add the FAC Cloud model."))
    return result["name"]


def _set_assistant_model(model: str) -> None:
    """The Assistant and FAC's own agents chat on `model`, as stopping moves them all off it."""
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME, sync_builtin_assistant

    if not frappe.db.exists("Flow Agent", ASSISTANT_AGENT_NAME):
        sync_builtin_assistant(model=model)
    _move_agents(
        frappe.get_all("Flow Agent", filters={"name": ["in", _assistant_and_fac_agents()]}, pluck="name"),
        model,
    )


def _move_off_fac_cloud() -> str | None:
    """Point the Helper Model, the Assistant and FAC's own agents away from FAC Cloud's models,
    so Flow can remove them. They move to another chat model the site has; with none they stay,
    and FAC Cloud is switched off under them. An agent the site made itself on FAC Cloud's model
    is left too: that also switches FAC Cloud off."""
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    ours = _our_models()
    if frappe.db.get_single_value("Flow Settings", "small_model") in ours:
        frappe.db.set_single_value("Flow Settings", "small_model", None)
    # FAC's agents are written on the Assistant's model, so they follow it.
    to_move = _agents_on(ours)
    other = _other_model()
    if not to_move or not other:
        return None
    _move_agents(to_move, other)
    return other if ASSISTANT_AGENT_NAME in to_move else None


def leave_stopped_fac_cloud(model, _event=None) -> None:
    """Flow Model on_update. After a stop with no other model, the Assistant and FAC's agents are
    still on FAC Cloud's switched-off models, and Flow only moves the Assistant once its model is
    deleted. So the next model the site adds or switches on takes them."""
    if model.provider in _our_providers() or model.embedding or not model.enabled:
        return
    server = _flow_server()
    if not server or server.enabled or not _is_fac_cloud(server.base_url):
        return
    for name in _agents_on(_our_models()):
        # The agent may be open in Desk: leave its timestamp alone.
        frappe.db.set_value("Flow Agent", name, "model", model.name, update_modified=False)


def _our_models() -> list[str]:
    providers = _our_providers()
    if not providers:
        return []
    return frappe.get_all("Flow Model", filters={"provider": ["in", providers]}, pluck="name")


def _other_model() -> str | None:
    """The chat model the Assistant would move to if Flow stopped using FAC Cloud."""
    other = frappe.get_all(
        "Flow Model",
        filters={"provider": ["not in", _our_providers() or [""]], "enabled": 1, "embedding": 0},
        pluck="name",
        order_by="creation asc",
        limit=1,
    )
    return other[0] if other else None


def _agents_on(models: list[str]) -> list[str]:
    """Which of the Assistant and FAC's own agents chat on one of `models`."""
    if not models:
        return []
    return frappe.get_all(
        "Flow Agent",
        filters={"model": ["in", models], "name": ["in", _assistant_and_fac_agents()]},
        pluck="name",
    )


def _move_agents(names: list[str], model: str) -> None:
    for name in names:
        agent = frappe.get_doc("Flow Agent", name)
        agent.model = model
        agent.save()


def _assistant_and_fac_agents() -> list[str]:
    from frappe.flow.assistant.assistant import ASSISTANT_AGENT_NAME

    # The retired Data Migration too: Flow won't delete a model that any agent still names.
    return [ASSISTANT_AGENT_NAME, FAC_AGENT_DOC, FOLLOW_UPS_DOC, DATA_MIGRATION_DOC]


def _flow_names_servers() -> bool:
    """Frappe v16.68+: Flow saves a server of one's own under its own name, with its API."""
    from frappe.flow.api.setup import connect

    return "api" in inspect.signature(connect).parameters


def _new_provider() -> str:
    """The name FAC Cloud's server is saved under when it is connected now."""
    return PROVIDER if _flow_names_servers() else LEGACY_PROVIDER


def _our_providers() -> list[str]:
    """FAC Cloud's servers in Flow: under either name, at FAC Cloud's address. A server of
    the site's own called custom_openai is not one of them."""
    rows = frappe.get_all(
        "Flow Provider",
        filters={"name": ["in", [PROVIDER, LEGACY_PROVIDER]]},
        fields=["name", "base_url"],
    )
    return [row.name for row in rows if _is_fac_cloud(row.base_url)]


def _flow_server():
    """FAC Cloud's server in Flow (its address and whether it's on), the one switched on
    first. With none: on Flow before v16.68, the site's own server under the one name
    both would need, which leaves no room for FAC Cloud."""
    fields = ["name", "base_url", "enabled"]
    ours = _our_providers()
    if ours:
        return frappe.get_all(
            "Flow Provider", filters={"name": ["in", ours]}, fields=fields, order_by="enabled desc"
        )[0]
    if _flow_names_servers():
        return None
    return frappe.db.get_value("Flow Provider", LEGACY_PROVIDER, fields, as_dict=True)


def _v1_url() -> str:
    """The FAC Cloud this site already talks to, so Flow's server is recognised as ours."""
    from frappe_assistant_core.chat.cloud_url import get_fac_cloud_url

    return f"{get_fac_cloud_url()}/v1"


def _is_fac_cloud(base_url: str | None) -> bool:
    return urlparse(base_url or "").hostname == urlparse(_v1_url()).hostname


def _client():
    from frappe_assistant_core.chat.fac_cloud_client import get_fac_cloud_client

    return get_fac_cloud_client()


def _require_client():
    if not flow_installed():
        frappe.throw(_("This site's Frappe has no Flow. Flow comes with Frappe v16.60 and later."))
    client = _client()
    if not client:
        frappe.throw(_("Connect this site to FAC Cloud first, in FAC Chat Settings."))
    return client


def _call(method, quiet: bool = False):
    """A FAC Cloud call. A refusal shows FAC Cloud's own reason; anything else says it
    could not be reached."""
    from assistant_runtime_sdk import ARAPIError, ARError

    try:
        return method()
    except ARError as e:
        frappe.log_error(title="FAC Cloud in Flow")
        if quiet:
            return None
        refused = isinstance(e, ARAPIError) and 400 <= (e.status_code or 0) < 500 and e.message
        frappe.throw(
            e.message if refused else _("FAC Cloud could not be reached. Try again in a few minutes.")
        )
