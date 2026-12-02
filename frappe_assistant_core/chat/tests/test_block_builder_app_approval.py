# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""An app's approval keys survive the snapshot.

An interrupted turn completes with ``BlockBuilder.snapshot()``, and the SPA replaces its live blocks
with it. The live socket path lifts AR's connected-app keys to the top level of the interaction
block; the snapshot must carry them under the same names, or the card loses its app chip, its
previews and its app-confirmation card the moment the turn completes.
"""

from frappe_assistant_core.chat.api.block_builder import BlockBuilder
from frappe_assistant_core.tests.base_test import BaseAssistantTest

APP_KEYS = {
    "app": "Gmail",
    "app_tool": "send_email",
    "required": ["to", "subject"],
}

CONFIRMATION_KEYS = {
    "app": "Gmail",
    "ar_kind": "app_confirmation",
    "allow_label": "Yes, send it",
    "deny_label": "No",
    "allow_value": "yes-1",
}


def _approval_block(reason: dict) -> dict:
    builder = BlockBuilder()
    interrupts = [{"id": "i1", "name": "tool-1", "reason": reason}]
    builder.add_approval_required("tool-1", "gmail_send_email", {"to": ["a@b.c"]}, interrupts)
    return builder.snapshot()[0]


class TestBlockBuilderAppApproval(BaseAssistantTest):
    def test_app_tool_keys_are_carried_to_the_block(self):
        # AR sends these in the approval reason for a connected app's tool.
        block = _approval_block({"type": "approval", "action": "Send", **APP_KEYS})

        for key, value in APP_KEYS.items():
            self.assertEqual(block[key], value, key)

    def test_app_confirmation_keys_are_carried_to_the_block(self):
        # AR relays an app's own confirmation as a single_select with these keys.
        reason = {
            "type": "single_select",
            "question": "Send it?",
            "options": ["Yes, send it", "No"],
            **CONFIRMATION_KEYS,
        }
        block = _approval_block(reason)

        for key, value in CONFIRMATION_KEYS.items():
            self.assertEqual(block[key], value, key)
        self.assertEqual(block["interactionType"], "single_select")

    def test_a_fac_approval_gains_no_app_keys(self):
        block = _approval_block({"type": "approval", "action": "Create ToDo"})

        for key in (*APP_KEYS, *CONFIRMATION_KEYS):
            self.assertNotIn(key, block)
