# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Runs a relay loop over a fake SDK stream, for the tests that check what it emits."""

from contextlib import ExitStack
from unittest.mock import MagicMock, patch

import frappe

from frappe_assistant_core.chat.api.chat import relay


def event(name: str, **data) -> dict:
    """An event as the SDK yields it."""
    return {"event": name, "data": data}


def run_relay_loop(relay_loop, events, session_id: str, user: str, **kwargs) -> list[dict]:
    """Run ``relay_loop`` over ``events``; return the socket payloads it emitted."""
    client = MagicMock()
    client.stream_chat.return_value = iter(events)
    emitted = []
    with ExitStack() as stack:
        enter = stack.enter_context
        enter(
            patch(
                "frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client",
                return_value=client,
            )
        )
        # The relay opens and tears down a worker-thread Frappe context; here it
        # runs inside the test's. set_user is stubbed because the real one resets
        # the running session.
        for name in ("init", "connect", "set_user", "destroy"):
            enter(patch(f"frappe.{name}"))
        enter(patch.object(relay, "is_cancelled", return_value=False))
        enter(patch.object(relay, "_update_subscription_cache"))
        enter(
            patch(
                "frappe_assistant_core.chat.quota_cache.get_quota_snapshot",
                return_value={"quota_used": 0, "quota_total": 100},
            )
        )
        enter(
            patch.object(
                relay, "_emit_socket_event", side_effect=lambda _sid, payload: emitted.append(payload)
            )
        )
        relay_loop(session_id=session_id, user=user, site=frappe.local.site, **kwargs)
    return emitted
