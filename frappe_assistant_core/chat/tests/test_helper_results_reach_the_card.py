# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A helper's findings can be opened as soon as the helpers return.

The chat card reads each helper's findings out of the ``delegate`` call's result.
At the general socket limit a longer result arrived as a preview the card cannot
read, so no row could be opened until the turn was read again. Drives both relay
loops over a fake SDK stream; the rows the loops write are rolled back.
"""

import json

import frappe

from frappe_assistant_core.chat.api.block_builder import MAX_EMIT_RESULT_CHARS
from frappe_assistant_core.chat.api.chat import relay
from frappe_assistant_core.chat.tests.relay_loop_harness import event, run_relay_loop
from frappe_assistant_core.tests.base_test import BaseAssistantTest

# The runtime sends a tool's text result as a list of text items.
FINDINGS = [{"text": "## t1 · Find the overdue invoices — done\n" + "- INV-0001 is overdue\n" * 800}]
# A resume continues the turn's saved row, which holds the card the user answered.
PENDING_CARD = {
    "type": "interaction",
    "id": "toolu_0",
    "interactionType": "approval",
    "tool_name": "create_document",
    "interrupts": [{"id": "int-1", "name": "create_document", "reason": {"type": "approval"}}],
    "status": "pending",
}


# The helpers had returned when the turn paused to ask the person something.
RUNNING_CALL = {
    "type": "tool_call",
    "id": "toolu_1",
    "tool_name": "delegate",
    "input": {"tasks": [{"task_id": "t1"}]},
    "status": "running",
}


def _delegation(message_id: str) -> list[dict]:
    """The turn hands a task to a helper and gets its findings back."""
    call = {"tool_id": "toolu_1", "tool_name": "delegate"}
    return [
        event("stream_start", message_id=message_id, zero_retention=False),
        event("tool_call_start", input={"tasks": [{"task_id": "t1"}]}, **call),
        event("tool_call_result", result=FINDINGS, status="success", **call),
        event("stream_complete", full_response="One is overdue.", credits_used=1, model="m"),
    ]


class TestHelperResultsReachTheCard(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.assertGreater(len(json.dumps(FINDINGS)), MAX_EMIT_RESULT_CHARS)
        self.user = self.make_throwaway_user("helper-results")
        frappe.set_user(self.user)
        self.sid = f"helper-results-{frappe.generate_hash(length=8)}"

    def tearDown(self):
        frappe.set_user("Administrator")
        super().tearDown()

    def _sent_result(self, relay_loop, events=None, **kwargs):
        events = events or _delegation("msg-1")
        emitted = run_relay_loop(relay_loop, events, self.sid, self.user, **kwargs)
        (sent,) = [p for p in emitted if p["event"] == "tool_call_result"]
        return sent["result"]

    def test_the_send_loop_sends_the_findings_whole(self):
        result = self._sent_result(
            relay._relay_ar_stream,
            full_prompt="Which invoices are overdue?",
            original_message="Which invoices are overdue?",
            context=None,
            message_name=None,
        )

        self.assertEqual(result, FINDINGS)

    def _resume(self, *saved_blocks, events=None):
        """Answer the card of a paused turn whose saved row holds ``saved_blocks``."""
        frappe.get_doc(
            {
                "doctype": "FAC Chat Message",
                "session_id": self.sid,
                "message_id": "msg-1",
                "user": self.user,
                "role": "assistant",
                "content": "I will create the ToDo once you approve.",
                "blocks": json.dumps([*saved_blocks, PENDING_CARD]),
            }
        ).insert(ignore_permissions=True)

        return self._sent_result(
            relay._relay_ar_interrupt_resume,
            events=events,
            interrupt_response=[{"interruptId": "int-1", "response": "approve"}],
            message_id="msg-1",
        )

    def test_the_resume_loop_sends_the_findings_whole(self):
        self.assertEqual(self._resume(), FINDINGS)

    def test_findings_that_arrive_on_a_resume_without_a_tool_name_are_sent_whole(self):
        # A resumed stream sends the result of a call made before the pause, with no name.
        events = [
            event("stream_start", message_id="msg-1", resumed=True, zero_retention=False),
            event("tool_call_result", tool_id="toolu_1", tool_name=None, result=FINDINGS, status="success"),
            event("stream_complete", full_response="One is overdue.", credits_used=1, model="m"),
        ]

        self.assertEqual(self._resume(RUNNING_CALL, events=events), FINDINGS)
