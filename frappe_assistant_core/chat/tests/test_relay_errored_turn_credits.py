# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""A turn that fails after its model calls is charged, so FAC shows the charge.

AR bills such a turn and sends what it cost as ``credits_used`` on the ``stream_error``.
FAC used to drop it: the errored answer read 0 credits and the quota meter missed the
charge (a live turn on 2026-12-03 was billed 385.4 credits and showed 0). Both relay
loops now add it to the turn's row, count it in the quota cache and send the row's total.

Everything outside the event loop is stubbed, so nothing touches the site.
"""

import unittest
from contextlib import ExitStack
from unittest.mock import MagicMock, patch

import frappe

from frappe_assistant_core.chat.api.chat import relay


def _error(**data) -> dict:
    return {
        "event": "stream_error",
        "data": {"error": "Something went wrong", "error_code": "LLM_ERROR", **data},
    }


def _run_relay(target, events, stored_credits, this_turns_row=True, continued_row=None, **kwargs):
    """Drive one relay loop; return emitted payloads, the persist mock and the quota mock."""
    client = MagicMock()
    client.stream_chat.return_value = iter(events)
    client.resume_interrupt_stream.return_value = iter(events)
    emitted = []

    def get_value(doctype, name=None, fieldname=None, *args, **kwargs):
        if isinstance(fieldname, list):
            # The row a Continue extends, read once when the Continue starts.
            return continued_row
        # The turn's row after the errored cycle was added to it.
        return stored_credits if fieldname == "credits_used" else None

    with ExitStack() as stack:
        enter = stack.enter_context
        enter(
            patch(
                "frappe_assistant_core.chat.fac_cloud_client.get_fac_cloud_client",
                return_value=client,
            )
        )
        # set_user is stubbed deliberately: the real one wipes the running session.
        for name in ("init", "connect", "set_user", "destroy", "log_error"):
            enter(patch(f"frappe.{name}"))
        enter(patch("frappe.db.get_value", side_effect=get_value))
        enter(patch("frappe.db.commit"))
        enter(patch.object(relay, "is_cancelled", return_value=False))
        enter(patch.object(relay, "_ensure_assistant_msg"))
        enter(patch.object(relay, "_persist_session_blob"))
        enter(patch.object(relay, "_end_credit_status_freshness"))
        persist = enter(
            patch.object(relay, "_write_partial_assistant_turn", return_value=("MSG-1", this_turns_row))
        )
        enter(patch.object(relay, "_persist_resume_cycle", return_value="MSG-1"))
        quota = enter(patch.object(relay, "_update_subscription_cache"))
        enter(patch.object(relay, "_emit_socket_event", side_effect=lambda _sid, p: emitted.append(p)))
        target(**kwargs)

    return [p for p in emitted if p.get("event") == "stream_error"], persist, quota


def _send(events, stored_credits=None, this_turns_row=True, **extra):
    continued_row = extra.pop("continued_row", None)
    return _run_relay(
        relay._relay_ar_stream,
        events,
        stored_credits,
        this_turns_row,
        continued_row,
        **extra,
        session_id="s1",
        full_prompt="hi",
        original_message="hi",
        context=None,
        message_name=None,
        user="member@example.com",
        site="site",
    )


class TestSendFunnel(unittest.TestCase):
    def test_the_charge_reaches_the_row_the_meter_and_the_client(self):
        events = [{"event": "stream_start", "data": {"message_id": "ar-1"}}, _error(credits_used=385.4)]
        errors, persist, quota = _send(events, stored_credits=385.4)

        self.assertEqual(persist.call_args.kwargs["credits_used"], 385.4)
        quota.assert_called_once_with(385.4)
        self.assertEqual(errors[-1]["credits_used"], 385.4)

    def test_a_turn_that_produced_nothing_still_keeps_its_charge(self):
        # Production: the model calls ran, then the turn failed before any text or card.
        errors, persist, _quota = _send([_error(credits_used=12.5)], stored_credits=12.5)

        persist.assert_called_once()
        self.assertEqual(errors[-1]["credits_used"], 12.5)

    def test_a_refusal_that_cost_nothing_is_not_persisted(self):
        errors, persist, quota = _send([_error()])

        persist.assert_not_called()
        quota.assert_not_called()
        self.assertIsNone(errors[-1]["credits_used"])

    def test_a_row_that_may_be_an_earlier_turns_is_not_read_back(self):
        # Production: AR named no turn, so the writer fell back to the latest row.
        errors, _persist, quota = _send(
            [_error(credits_used=12.5)], stored_credits=90.0, this_turns_row=False
        )

        quota.assert_called_once_with(12.5)
        self.assertEqual(errors[-1]["credits_used"], 12.5)


class TestRefusedContinue(unittest.TestCase):
    ANSWER = frappe._dict(
        name="MSG-OLD",
        content="first part",
        credits_used=40.0,
        model_breakdown=None,
        tool_calls=None,
        blocks="[]",
    )

    def _continue(self, events):
        return _send(events, continued_row=self.ANSWER, continue_from_message_id="ar-old")

    def test_a_continue_refused_with_no_cost_leaves_the_answer_continuable(self):
        # Production: AR refuses the Continue at its gate (SESSION_BUSY) before any model call,
        # so its stream_error carries no credits_used.
        errors, persist, quota = self._continue([_error(error_code="SESSION_BUSY")])

        persist.assert_not_called()
        quota.assert_not_called()
        self.assertEqual(errors[-1]["error_code"], "SESSION_BUSY")
        self.assertIsNone(errors[-1]["credits_used"])

    def test_a_continue_that_cost_something_is_added_to_its_answer(self):
        errors, persist, quota = self._continue([_error(credits_used=12.5)])

        persist.assert_called_once()
        self.assertEqual(persist.call_args.kwargs["credits_used"], 12.5)
        quota.assert_called_once_with(12.5)


class TestPartialWriterAddsTheCharge(unittest.TestCase):
    def test_the_latest_row_of_the_session_is_not_charged(self):
        # Tier 2: no row carries this turn's id, so the latest one may be an earlier turn.
        with patch.object(relay, "_find_assistant_msg_by_message_id", return_value=None), patch(
            "frappe.db.get_value", return_value="MSG-OLD"
        ), patch.object(relay, "_set_faco_message_with_retry") as setter:
            row, this_turns_row = relay._write_partial_assistant_turn(
                "S1", None, "", [{"type": "text"}], [], "", "errored", credits_used=385.4
            )

        self.assertEqual((row, this_turns_row), ("MSG-OLD", False))
        self.assertNotIn("credits_used", setter.call_args[0][1])

    def test_the_cycle_is_added_to_what_the_row_holds(self):
        with patch.object(relay, "_find_assistant_msg_by_message_id", return_value="MSG-1"), patch(
            "frappe.db.get_value", return_value=40.0
        ), patch.object(relay, "_set_faco_message_with_retry") as setter:
            relay._persist_partial_assistant_turn(
                "S1", "ar-1", "", [{"type": "text"}], [], "", "errored", credits_used=385.4
            )

        self.assertEqual(setter.call_args[0][1]["credits_used"], 425.4)

    def test_no_charge_leaves_the_credits_alone(self):
        with patch.object(relay, "_find_assistant_msg_by_message_id", return_value="MSG-1"), patch.object(
            relay, "_set_faco_message_with_retry"
        ) as setter:
            relay._persist_partial_assistant_turn("S1", "ar-1", "txt", [], [], "", "errored")

        self.assertNotIn("credits_used", setter.call_args[0][1])


class TestErroredResumeCycle(unittest.TestCase):
    def test_the_resume_cycles_charge_is_appended_to_the_turn(self):
        with patch.object(relay, "_persist_resume_cycle", return_value="MSG-1") as resume:
            row = relay._persist_errored_resume_cycle(
                "S1", "ar-1", "m1", "", MagicMock(), [], credits_used=7.5
            )

        self.assertEqual(row, "MSG-1")
        self.assertEqual(resume.call_args.kwargs["credits_used"], 7.5)

    def test_a_resume_with_no_row_of_its_own_returns_none_for_the_read_back(self):
        builder = MagicMock()
        builder.snapshot.return_value = []
        with patch.object(relay, "_persist_resume_cycle", return_value=None), patch.object(
            relay, "_write_partial_assistant_turn", return_value=("MSG-OLD", False)
        ):
            row = relay._persist_errored_resume_cycle("S1", None, None, "", builder, [], credits_used=7.5)

        self.assertIsNone(row)
