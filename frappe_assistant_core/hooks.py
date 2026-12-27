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

import hashlib
import os

from . import __version__ as app_version
from .flow.offered_tools import HOOK_PATHS as FLOW_TOOL_PATHS

app_name = "frappe_assistant_core"
app_title = "Frappe Assistant Core"
app_publisher = "Paul Clinton"
app_description = "AI Assistant integration core for Frappe Framework"
app_logo_url = "/assets/frappe_assistant_core/images/FAC_mark.svg"
app_email = "jypaulclinton@gmail.com"
app_license = "AGPL-3.0"
app_version = app_version

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/frappe_assistant_core/css/frappe_assistant_core.css"
# app_include_js = "/assets/frappe_assistant_core/js/frappe_assistant_core.js"

# include js, css files in header of web template
# web_include_css = "/assets/frappe_assistant_core/css/frappe_assistant_core.css"
# web_include_js = "/assets/frappe_assistant_core/js/frappe_assistant_core.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "frappe_assistant_core/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# "Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
jenv = {
    "methods": [
        "frappe_assistant_core.utils.template_helpers.get_assistant_status",
        "frappe_assistant_core.utils.template_helpers.get_tool_count",
    ]
}

# Installation
# ------------

# before_install hooks can be added here if needed

after_install = [
    "frappe_assistant_core.utils.migration_hooks.after_install",
    "frappe_assistant_core.utils.email_invite.send_fac_admin_invite",
    "frappe_assistant_core.utils.model_warmup.warm_paddleocr_models",
]


# Uninstallation
# ------------

# before_uninstall = "frappe_assistant_core.uninstall.before_uninstall"
after_uninstall = "frappe_assistant_core.utils.migration_hooks.after_uninstall"

# Fired before ANY app is uninstalled (including other apps). Used to clean up
# FAC Skill rows registered by that app via its assistant_skills hook.
before_app_uninstall = "frappe_assistant_core.utils.migration_hooks.before_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "frappe_assistant_core.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

permission_query_conditions = {
    "Assistant Audit Log": "frappe_assistant_core.utils.permissions.get_audit_permission_query_conditions",
    "Prompt Template": "frappe_assistant_core.utils.permissions.get_prompt_permission_query_conditions",
    "FAC Skill": "frappe_assistant_core.utils.permissions.get_skill_permission_query_conditions",
    "FAC Page": (
        "frappe_assistant_core.assistant_core.doctype.fac_page.fac_page.get_permission_query_conditions"
    ),
}

# has_permission = {
# "Event": "frappe.desk.doctype.event.event.has_permission",
# }

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# "ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

doc_events = {
    "Assistant Core Settings": {"on_update": "frappe_assistant_core.utils.cache.invalidate_settings_cache"},
    "Assistant Audit Log": {"after_insert": "frappe_assistant_core.utils.cache.invalidate_dashboard_cache"},
}

# Scheduled Tasks
# ---------------

scheduler_events = {
    "cron": {
        "0 0 * * *": [
            "frappe_assistant_core.assistant_core.server.cleanup_old_logs",
            # old-ID rows whose record was deleted by hand since (#34244)
            "frappe_assistant_core.utils.import_keys.sweep_orphans",
            # MCP task rows past their 24 h TTL (spec §7.4)
            "frappe_assistant_core.mcp.tasks.delete_expired",
            # refresh every marketplace catalogue and the official block list
            "frappe_assistant_core.marketplace.sync.sync_all",
        ],
        "*/30 * * * *": ["frappe_assistant_core.utils.cache.warm_cache"],
        # a confirmed site rebind whose new secret no open browser collected (#35831)
        "*/5 * * * *": ["frappe_assistant_core.chat.api.settings.registration.collect_pending_rebind_secret"],
        # a tenant whose AR packs could not be moved to the marketplace yet: try again
        "0 * * * *": ["frappe_assistant_core.marketplace.migration.run_pending"],
        # a migration plan whose worker died is Running for ever: end it (#34431)
        "*/10 * * * *": ["frappe_assistant_core.utils.import_plan.sweep_dead_plans"],
    },
    # Hourly tasks removed - no longer needed after Assistant Connection Log removal
}

# Testing
# -------

# before_tests = "frappe_assistant_core.install.before_tests"

# Overriding Methods
# ------------------------------
#
# Override Frappe's OAuth endpoints
# - openid_configuration: Add MCP-required fields
# - get_token: Properly handle Basic auth for client authentication
override_whitelisted_methods = {
    "frappe.integrations.oauth2.openid_configuration": "frappe_assistant_core.api.oauth_discovery.openid_configuration",
    "frappe.integrations.oauth2.get_token": "frappe_assistant_core.api.oauth_token.get_token",
}

# Custom Page Renderers
# ----------------------

# Handle .well-known OAuth endpoints with custom renderer, and serve FAC Chat's
# service worker at /copilot/sw.js (in scope for the SPA; see chat/service_worker.py)
page_renderer = [
    "frappe_assistant_core.api.oauth_wellknown_renderer.WellKnownRenderer",
    "frappe_assistant_core.chat.service_worker.FACChatServiceWorker",
    # A FAC Page installed as an app of its own, at /fac-app/page/<name>/app (chat/page_app)
    "frappe_assistant_core.chat.page_app.renderer.FacPageAppRenderer",
]

#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# "Task": "frappe_assistant_core.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# A record an import made (a customer, an item) can be deleted although the import key map
# still names it: the map never blocks that, and a row whose record is gone stops resolving (#34244).
ignore_links_on_delete = ["FAC Import Key Map"]


# User Data Protection
# --------------------

# user_data_fields = [
# {
# "doctype": "{doctype_1}",
# "filter_by": "{filter_by}",
# "redact_fields": ["{field_1}", "{field_2}"],
# "partial": 1,
# },
# {
# "doctype": "{doctype_2}",
# "filter_by": "{filter_by}",
# "partial": 1,
# },
# {
# "doctype": "{doctype_3}",
# "strict": False,
# },
# {
# "doctype": "{doctype_4}"
# }
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# "frappe_assistant_core.auth.validate"
# ]

# Request Hooks
# -------------

# Handle CORS for OAuth endpoints (dynamic client registration, token endpoints, etc.)
# Sets frappe.conf.allow_cors (V15) and frappe.local.allow_cors (V16+) based on
# "Allowed Public Client Origins" setting - works immediately without restart
before_request = ["frappe_assistant_core.api.oauth_cors.set_cors_for_oauth_endpoints"]

# Automatically update python controller files with type annotations for DocTypes
# Use Developer Mode in Bench set up to auto append type annotation
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# "Logging DocType Name": 30  # days to retain logs
# }

# Standard Roles
# ---------------

standard_roles = [
    {"role": "Assistant User", "role_color": "#3498db"},
    {"role": "Assistant Admin", "role_color": "#e74c3c"},
]

# Boot
# -----

# boot_session = "frappe_assistant_core.boot.boot_session"

# Startup
# -------

app_startup = "frappe_assistant_core.startup.startup"
before_migrate = "frappe_assistant_core.utils.migration_hooks.before_migrate"
after_migrate = [
    "frappe_assistant_core.startup.startup",
    "frappe_assistant_core.utils.migration_hooks.after_migrate",
    # The widget's route list is cached without expiry; an upgrade can change which apps are supported.
    "frappe_assistant_core.chat.embed.apps.clear_routes_cache",
]

# Fixtures
# --------

fixtures = [
    {"doctype": "Custom Field", "filters": {"dt": "User", "fieldname": ["in", ["assistant_enabled"]]}},
    {
        "doctype": "Custom Field",
        "filters": {"dt": "File", "fieldname": ["in", ["fac_pending_chat_attachment"]]},
    },
    {"doctype": "Role", "filters": {"role_name": ["in", ["Assistant User", "Assistant Admin"]]}},
    # System prompt templates - these are installed via after_migrate hook
    # because they require special handling for child table data (arguments)
]

# Enhanced Plugin Architecture
# ----------------------------

# Tool discovery from external apps via hooks
assistant_tools = [
    # Core tools are discovered automatically from plugins
]

# FAC's own tools, agents and triggers in Frappe Flow (v16.60+, #35738, #35742). Frappe v15
# never reads these hooks.
flow_tools = FLOW_TOOL_PATHS
flow_agents = ["frappe_assistant_core.flow.agents.flow_agents"]
flow_triggers = ["frappe_assistant_core.flow.triggers.flow_triggers"]
# A site's first Flow model: write FAC's agents then, not at the next migrate.
doc_events.setdefault("Flow Model", {})["after_insert"] = "frappe_assistant_core.flow.agents.on_new_model"
# FAC is the Assistant's sub-agent, and one on a disabled model would stop every Assistant chat.
for _doctype in ("Flow Model", "Flow Agent"):
    doc_events.setdefault(_doctype, {})["on_update"] = [
        "frappe_assistant_core.flow.assistant.keep_fac_agent_on_a_usable_model"
    ]
# After a stop with no other model, the next one takes over from FAC Cloud's; first, so that
# FAC's agent is checked against where the Assistant ends up.
doc_events["Flow Model"]["on_update"].insert(
    0, "frappe_assistant_core.flow.fac_cloud.leave_stopped_fac_cloud"
)
# Flow resets its Assistant's tools and sub-agents at each of these, before any other app's hook runs.
after_migrate.append("frappe_assistant_core.flow.assistant.sync_assistant")
# Follow-ups is opt-in: an agent installed before that goes once no trigger is on.
after_migrate.append("frappe_assistant_core.flow.triggers.retire_follow_ups")
after_migrate.append("frappe_assistant_core.flow.assistant.retire_data_migration")
after_app_install = ["frappe_assistant_core.flow.assistant.sync_assistant"]
after_app_uninstall = ["frappe_assistant_core.flow.assistant.sync_assistant"]

# Tool configuration overrides
assistant_tool_configs = {
    # Example tool config:
    # "document_create": {
    #     "max_batch_size": 100,
    #     "timeout": 30
    # }
}


# --- FAC Chat: unconditional registration with runtime gates ---
#
# All chat hooks below are registered at every worker boot regardless of the
# `Assistant Core Settings.enable_fac_chat` toggle. Each consumer checks the
# gate at request time via `frappe_assistant_core.chat.gate.is_chat_enabled()`:
#
#   - Widget JS: the launcher mounts nothing when the gate is off
#   - SPA `/copilot` controller: returns 404 when off
#   - `add_to_apps_screen`: `has_permission` (can_use_faco) returns False
#   - `doc_events` dispatcher: early-returns when off
#   - `scheduler_events`: handlers early-return when off
#   - Permission hooks: cheap to keep registered; only invoked when querying
#     chat DocTypes, which doesn't happen meaningfully when chat is off
#
# This eliminates the boot-time gate entirely so toggling FAC Chat from the
# admin UI takes effect immediately across all workers without `bench restart`.

# Widget assets ship unhashed and Frappe serves /assets with `max-age=43200`, so
# a browser keeps running the previous widget for up to 12h after a deploy. That
# silently splits client and server across a release — the browser-tool progress
# protocol was the first contract where an old cached widget actively broke the
# new server.
#
# The app version busts the cache across RELEASES, but semantic-release owns it
# (.releaserc rewrites __init__.py), so it never moves within one — which is
# every dev rebuild and every manual same-version deploy. A short digest of the
# widget sources covers that gap: it changes when and only when the files do,
# and unlike an mtime it agrees across workers and machines.
_WIDGET_ASSET_DIR = os.path.join(os.path.dirname(__file__), "public", "chat", "widget")


def _widget_asset_revision(directory: str = None) -> str:
    """Short digest of the widget sources, or "" when they cannot be read.

    Vendor bundles under libs/ are excluded — they are pinned and move with
    releases. A stale stamp is a caching problem; raising here is an outage,
    so every failure degrades to the release version alone.
    """
    directory = directory or _WIDGET_ASSET_DIR
    try:
        digest = hashlib.sha1()
        for name in sorted(os.listdir(directory)):
            if not name.endswith((".js", ".css")):
                continue
            # `directory` is a module-relative constant and `name` comes from
            # os.listdir of it, filtered to .js/.css — no request data here.
            path = os.path.join(directory, name)
            with open(path, "rb") as handle:  # nosemgrep: frappe-security-file-traversal
                digest.update(handle.read())
        return digest.hexdigest()[:10]
    except Exception:
        return ""


_WIDGET_ASSET_REVISION = _widget_asset_revision()
_WIDGET_ASSET_VERSION = f"{app_version}-{_WIDGET_ASSET_REVISION}" if _WIDGET_ASSET_REVISION else app_version


def _widget_asset(path: str) -> str:
    return f"{path}?v={_WIDGET_ASSET_VERSION}"


# The widget ships its own stylesheet inside its Shadow DOM, so the Desk
# loads no widget CSS.
app_include_css = []

# The widget itself is a hashed Vite build; `widget_loader.js` imports it from
# the entry that `extend_bootinfo` reads out of the build manifest.
extend_bootinfo = ["frappe_assistant_core.chat.widget_boot.extend_bootinfo"]

# Standalone Frappe apps (Helpdesk, Insights…) render their own HTML, which app_include_js never
# reaches. The hook adds the widget loader to apps an admin enabled; see chat/embed/inject.py.
after_request = ["frappe_assistant_core.chat.embed.inject.inject_widget"]

app_include_js = [
    _widget_asset("/assets/frappe_assistant_core/js/chat_banner.js"),
    # Diagnostics right after the banner: it records console and network from
    # the moment it loads, and a Desk boot error is exactly the one users
    # complain about. Depends only on the redact helper loaded immediately
    # above it, so it cannot fail to load.
    _widget_asset("/assets/frappe_assistant_core/chat/widget/widget_diagnostics_redact.js"),
    _widget_asset("/assets/frappe_assistant_core/chat/widget/widget_diagnostics_recorder.js"),
    _widget_asset("/assets/frappe_assistant_core/chat/widget/widget_loader.js"),
]

# SPA route — always registered. `www/copilot.py` returns 404 when the gate
# is off so the route exists but is inert.
website_route_rules = [
    {"from_route": "/copilot/<path:app_path>", "to_route": "copilot"},
]

# Apps-screen entry: FAC Chat itself. `can_use_faco` enforces the chat gate at request time.
add_to_apps_screen = [
    {
        "name": "FAC",
        "logo": "/assets/frappe_assistant_core/images/FAC_mark.svg",
        "title": "FAC",
        "route": "/copilot",
        "has_permission": "frappe_assistant_core.chat.api.settings.access.can_use_faco",
    }
]

# Seed FAC Chat Settings defaults on fresh install.
after_install.append("frappe_assistant_core.chat.hooks.install.after_install")

# Refresh the read-only fac_cloud_url mirror from site_config, and log loudly
# if a registered site is being repointed (see chat/cloud_url.py).
after_migrate.append("frappe_assistant_core.chat.cloud_url.sync_cloud_url_mirror")
# FAC Bot in Raven: create the bot on migrate once switched on; the cached on/off state follows
# FAC Chat Settings.
after_migrate.append("frappe_assistant_core.integrations.raven.bot.ensure_bot_after_migrate")
# A personal data deletion only redacts text: an import session's files go with it too (#34539).
# on_change, not on_update: Frappe ends the request with db_set("status", "Deleted"), which runs
# on_change only (on_change also runs after every save).
doc_events.setdefault("Personal Data Deletion Request", {})["on_change"] = (
    "frappe_assistant_core.utils.import_retention.purge_user_sessions"
)
doc_events.setdefault("FAC Chat Settings", {})["on_update"] = (
    "frappe_assistant_core.integrations.raven.bot.clear_state_cache"
)
# FAC Bot answers Raven DMs and @mentions; dormant unless Raven is installed and the bot exists.
doc_events["Raven Message"] = {
    "after_insert": "frappe_assistant_core.integrations.raven.triggers.on_insert",
    "on_update": "frappe_assistant_core.integrations.raven.triggers.on_update",
    "on_trash": "frappe_assistant_core.integrations.raven.triggers.on_trash",
}
scheduler_events["cron"].setdefault("*/5 * * * *", []).append(
    "frappe_assistant_core.integrations.raven.sweep.finish_interrupted_replies"
)

# Permission filters for chat DocTypes — registered unconditionally; only
# fires when someone queries these tables, which is itself a chat-on activity.
permission_query_conditions.update(
    {
        "FAC Chat Message": (
            "frappe_assistant_core.chat.utils.permissions.get_faco_message_permission_query_conditions"
        ),
        "FAC Chat Usage Log": (
            "frappe_assistant_core.chat.utils.permissions.get_faco_usage_log_permission_query_conditions"
        ),
        "FAC Chat User Preferences": (
            "frappe_assistant_core.chat.utils.permissions"
            ".get_faco_user_preferences_permission_query_conditions"
        ),
        "FAC Chat Conversation": (
            "frappe_assistant_core.chat.utils.permissions.get_faco_conversation_permission_query_conditions"
        ),
        "FAC Chat Project": (
            "frappe_assistant_core.chat.utils.permissions.get_faco_project_permission_query_conditions"
        ),
        # Zero-retention session blob: scoped to owner only (no System Manager
        # role exemption — only literal Administrator) to close the All-role IDOR.
        "FAC Chat Session State": (
            "frappe_assistant_core.chat.doctype.fac_chat_session_state"
            ".fac_chat_session_state.get_permission_query_conditions"
        ),
        # Import sessions follow FAC Chat Message: their user, and System Managers.
        "FAC Import Session": (
            "frappe_assistant_core.assistant_core.doctype.fac_import_session"
            ".fac_import_session.get_permission_query_conditions"
        ),
    }
)

has_permission = {
    "FAC Chat Message": ("frappe_assistant_core.chat.utils.permissions.has_faco_message_permission"),
    "FAC Chat Usage Log": ("frappe_assistant_core.chat.utils.permissions.has_faco_usage_log_permission"),
    "FAC Chat User Preferences": (
        "frappe_assistant_core.chat.utils.permissions.has_faco_user_preferences_permission"
    ),
    "FAC Chat Conversation": (
        "frappe_assistant_core.chat.utils.permissions.has_faco_conversation_permission"
    ),
    "FAC Chat Project": ("frappe_assistant_core.chat.utils.permissions.has_faco_project_permission"),
    "FAC Chat Session State": (
        "frappe_assistant_core.chat.doctype.fac_chat_session_state.fac_chat_session_state.has_permission"
    ),
    "FAC Import Session": (
        "frappe_assistant_core.assistant_core.doctype.fac_import_session.fac_import_session.has_permission"
    ),
    # A personal page opens only for its owner; System Managers act on any page.
    "FAC Page": "frappe_assistant_core.assistant_core.doctype.fac_page.fac_page.has_permission",
}

# Wildcard doc_events dispatcher.
#
# WHY A WILDCARD: FAC Chat lets an admin attach a workflow to any DocType on
# their own site, including custom ones that do not exist when this file is
# read. The set of watched DocTypes is therefore only knowable at runtime, so
# there is no finite `doc_events` map that could express it. Frappe's own
# Server Script solves the same problem the same way — see
# `frappe/core/doctype/server_script/server_script_utils.py`.
#
# WHY IT IS SAFE (see chat/workflows/triggers/dispatcher.py):
#   1. Bails on in_migrate / in_install / in_patch / in_import BEFORE any DB
#      read, so schema operations are untouched and a half-migrated site can
#      never be queried through it.
#   2. Then `is_chat_enabled()` — a per-request cached flag that is 0 by
#      default. On an MCP-only site chat is off forever, so the hot path is a
#      cached boolean check and nothing else: no trigger map is loaded.
#   3. Then event allow-list, DocType blocklist, and a trigger-map lookup —
#      all in-memory, all early-returning.
#   4. `dispatch()` wraps everything in try/except and logs. A workflow-trigger
#      failure can never block or roll back a customer's document save.
#
# NOTE FOR MARKETPLACE REVIEW: the FC auditor flags any wildcard doc_events.
# This is the justification; the guards above are the mitigation.
doc_events.update(
    {
        "*": {
            "after_insert": ("frappe_assistant_core.chat.workflows.triggers.dispatcher.dispatch"),
            "on_update": ("frappe_assistant_core.chat.workflows.triggers.dispatcher.dispatch"),
            "on_submit": ("frappe_assistant_core.chat.workflows.triggers.dispatcher.dispatch"),
            "on_cancel": ("frappe_assistant_core.chat.workflows.triggers.dispatcher.dispatch"),
            "on_trash": ("frappe_assistant_core.chat.workflows.triggers.dispatcher.dispatch"),
        }
    }
)

# Scheduled jobs — each handler early-returns when chat is off.
scheduler_events["cron"].update(
    {
        "0 */6 * * *": ["frappe_assistant_core.chat.api.billing.sync.scheduled_sync_subscription"],
    }
)
# setdefault: the Raven sweep above already owns this schedule, and update() would replace it.
scheduler_events["cron"].setdefault("*/5 * * * *", []).append(
    "frappe_assistant_core.chat.push_relay.poll_pending_push"
)
scheduler_events["cron"]["*/5 * * * *"].append(
    "frappe_assistant_core.marketplace.usage.scheduled_flush_usage_counts"
)
# Frappe keeps keys starting with these through bench clear-cache. Without them a deploy loses
# unreported results and unstored usage counts, resets the daily news cap, and hides the Billing
# switch until the next poll.
persistent_cache_keys = [
    "fac_push_results",
    "fac_push_reported_users",
    "fac_push_capped:",
    "fac_push_admins",
    "fac_usage_counts:",
]
scheduler_events.setdefault("daily", [])
scheduler_events["daily"].extend(
    [
        "frappe_assistant_core.chat.scheduler.retention.cleanup_old_messages",
        "frappe_assistant_core.utils.import_retention.purge_old_sessions",
        "frappe_assistant_core.chat.scheduler.attachment_sweep.sweep_orphan_chat_attachments",
        "frappe_assistant_core.chat.workflows.triggers.cleanup.prune_trigger_logs",
        "frappe_assistant_core.marketplace.usage.purge_old_usage_counts",
    ]
)

# frappe.enqueue has no retry policy, so a trigger fire lost to an AR outage is
# gone unless something sweeps it back up.
scheduler_events.setdefault("hourly", [])
scheduler_events["hourly"].append(
    "frappe_assistant_core.chat.workflows.triggers.sweeper.sweep_failed_trigger_fires"
)

default_log_clearing_doctypes = {
    "Error Log": 30,
}

user_data_fields = [
    {"doctype": "FAC Chat Message", "filter_by": "user", "strict": False},
    {"doctype": "FAC Chat User Preferences", "filter_by": "user", "strict": False},
    {"doctype": "FAC Chat Usage Log", "filter_by": "user", "strict": False},
    {"doctype": "FAC Import Session", "filter_by": "user", "strict": False},
    {"doctype": "FAC Chat Conversation", "filter_by": "user", "strict": False},
    {"doctype": "FAC Chat Project", "filter_by": "user", "strict": False},
]

# NOTE: FACO browser and document tools are discovered via the `plugins/faco/`
# plugin directory (see `plugins/faco/plugin.py`). They must NOT be re-listed
# in `assistant_tools` — that hook is for external apps to inject tools into
# the "custom_tools" plugin slot, and listing them here would cause the same
# tools to be registered twice with the wrong `plugin_name` (the hook copy
# overwrites the directory copy, mislabelling FACO tools as "custom_tools").
