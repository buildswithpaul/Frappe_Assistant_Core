# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Tests for how a prompt template's arguments reach its text."""

import frappe

from frappe_assistant_core.api.handlers.prompts import PromptTemplateManager, _get_prompt_from_database
from frappe_assistant_core.tests.base_test import BaseAssistantTest


class TestBooleanPromptArguments(BaseAssistantTest):
    def setUp(self):
        super().setUp()
        self.prompt_id = f"tq-bool-{frappe.generate_hash(length=6).lower()}"
        frappe.get_doc(
            {
                "doctype": "Prompt Template",
                "prompt_id": self.prompt_id,
                "title": "Margins",
                "description": "Margins by category.",
                "status": "Published",
                "rendering_engine": "Jinja2",
                "template_content": "Margins.{% if by_territory %} Split by territory.{% endif %}",
                "arguments": [
                    {
                        "argument_name": "by_territory",
                        "argument_type": "boolean",
                        "description": "Break by territory",
                        "default_value": "false",
                    }
                ],
            }
        ).insert()

    def render(self, arguments: dict) -> str:
        response = _get_prompt_from_database(self.prompt_id, arguments, PromptTemplateManager())
        return response["messages"][0]["content"]["text"]

    def test_a_false_default_leaves_the_section_out(self):
        self.assertEqual(self.render({}), "Margins.")

    def test_text_that_means_no_leaves_the_section_out(self):
        # The chat form and MCP clients send every argument as text.
        for value in ("false", "0", False, 0):
            with self.subTest(value=value):
                self.assertEqual(self.render({"by_territory": value}), "Margins.")

    def test_text_that_means_yes_keeps_the_section(self):
        for value in ("true", "1", True, 1):
            with self.subTest(value=value):
                self.assertEqual(self.render({"by_territory": value}), "Margins. Split by territory.")
