# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Message bodies: Markdown becomes a designed email, HTML is sent as written."""

from unittest.mock import patch

from bs4 import BeautifulSoup

from frappe_assistant_core.tests.base_test import BaseAssistantTest
from frappe_assistant_core.utils.message_body import as_html_body, is_html, render_report

TABLE = "| Customer | Overdue (INR) |\n|---|---|\n| Acme & Co | 3,720.50 |\n| Blue Ltd | (12.00) |\n"


def _soup(html: str) -> BeautifulSoup:
    return BeautifulSoup(html, "html.parser")


class TestLetter(BaseAssistantTest):
    def test_markdown_becomes_formatted_html(self):
        soup = _soup(as_html_body(f"## Position\n\n- **Total:** INR 5\n\n{TABLE}"))
        self.assertEqual(soup.h2.text, "Position")
        self.assertEqual(soup.li.strong.text, "Total:")
        self.assertEqual([td.text for td in soup.find_all("td")][:2], ["Acme & Co", "3,720.50"])
        self.assertNotIn("##", soup.text)
        self.assertNotIn("|", soup.text)

    def test_every_styled_element_carries_its_own_style(self):
        # Gmail drops <style> blocks in many views, so the look has to be inline.
        soup = _soup(as_html_body(f"Hi\n\n{TABLE}"))
        for tag in soup.find_all(["p", "table", "th", "td"]):
            self.assertTrue(tag.get("style"), tag)

    def test_plain_text_keeps_its_words_and_line_breaks(self):
        soup = _soup(as_html_body("1 < 2 & co,\nfile_name_x and #1234\n\nThanks"))
        self.assertEqual([p.get_text("|") for p in soup.find_all("p")][1], "Thanks")
        self.assertIn("1 < 2 & co,", soup.text)
        self.assertIn("file_name_x and #1234", soup.text)
        self.assertEqual(len(soup.find_all("br")), 1)
        self.assertIsNone(soup.em)

    def test_a_line_of_dashes_under_a_name_is_a_rule_not_a_heading(self):
        soup = _soup(as_html_body("Regards,\nPriya\n---\nAcme"))
        self.assertIsNone(soup.h2)
        self.assertIsNotNone(soup.hr)

    def test_a_list_or_table_right_after_text_is_still_one(self):
        soup = _soup(as_html_body(f"Key points:\n- a\n- b\n\nInvoices:\n{TABLE}"))
        self.assertEqual(len(soup.find_all("li")), 2)
        self.assertIsNotNone(soup.table)

    def test_number_columns_align_right_without_being_told_to(self):
        soup = _soup(as_html_body(TABLE))
        heads, cells = soup.find_all("th"), soup.find_all("td")
        self.assertIn("text-align:left", heads[0]["style"])
        for cell in (heads[1], cells[1], cells[3]):
            self.assertIn("text-align:right", cell["style"])

    def test_html_is_sent_as_written(self):
        body = '<p style="color:red">Hi</p>\n<p>Bye</p>'
        self.assertEqual(as_html_body(body), f"<div>{body}</div>")

    def test_an_inline_tag_does_not_make_markdown_html(self):
        body = "**Hi**\n\n| A | B |\n|---|---|\n| a<br>b | 1 |"
        self.assertFalse(is_html(body))
        soup = _soup(as_html_body(body))
        self.assertEqual(soup.strong.text, "Hi")
        self.assertIsNotNone(soup.td.br)

    def test_a_break_tag_at_the_end_of_a_line_is_one_break(self):
        soup = _soup(as_html_body("Hi Priya,<br>\nThe fix ships **Friday**.<br/>\nBob"))
        self.assertEqual(len(soup.find_all("br")), 2)

    def test_unsafe_markup_in_markdown_is_removed(self):
        html = as_html_body(
            'Hi <script>alert(1)</script><img src="https://t.example/p.gif" onerror="x()"> '
            "[pay](javascript:alert(1)) [ok](https://a.example/x_y_z)"
        )
        soup = _soup(html)
        for word in ("script", "onerror", "t.example"):
            self.assertNotIn(word, html)
        self.assertEqual(
            [a.get("href") for a in soup.find_all("a") if a.get("href")], ["https://a.example/x_y_z"]
        )

    def test_frappes_own_markdown_pass_leaves_the_body_alone(self):
        # Helpdesk sends with as_markdown=True.
        import frappe

        body = as_html_body("Ships *Friday*\nThanks")
        self.assertEqual(_soup(frappe.utils.md_to_html(body)).text.strip(), _soup(body).text.strip())

    def test_empty_body(self):
        self.assertEqual(_soup(as_html_body(None)).text, "")


class TestReport(BaseAssistantTest):
    REPORT = {
        "title": "Weekly collections brief",
        "company": "Wood & Craft",
        "key_figures": [
            {"label": "Overdue", "value": "INR 18,641", "note": "72.9% of outstanding"},
            {"label": "Not yet due", "value": "INR 6,936"},
        ],
    }

    def test_report_shows_company_title_figures_and_body(self):
        soup = _soup(render_report("**Call Acme first.**", self.REPORT))
        self.assertEqual(soup.h1.text, "Weekly collections brief")
        for text in ("Wood & Craft", "Overdue", "INR 18,641", "72.9% of outstanding", "Not yet due"):
            self.assertIn(text, soup.text)
        self.assertEqual(soup.strong.text, "Call Acme first.")

    def test_the_title_is_not_repeated(self):
        for heading in ("# Weekly Collections Brief", "## Weekly collections brief (17 Dec 2026)"):
            with self.subTest(heading=heading):
                soup = _soup(render_report(f"{heading}\n\nHello", self.REPORT))
                self.assertEqual(len(soup.find_all(["h1", "h2"])), 1)
                self.assertIn("Hello", soup.text)

    def test_a_letter_does_not_carry_the_report_colour(self):
        self.assertNotIn("#0F6E5C", as_html_body(TABLE))
        self.assertIn("#0F6E5C", render_report(TABLE, self.REPORT))

    def test_the_company_defaults_to_the_users_unless_it_is_blank(self):
        with patch("frappe_assistant_core.utils.email_design.get_user_default", return_value="Own Co"):
            self.assertIn("Own Co", render_report("x", {"title": "T"}))
            self.assertNotIn("Own Co", render_report("x", {"title": "T", "company": ""}))

    def test_fields_are_escaped(self):
        html = render_report(
            "x",
            {
                "title": "<script>t</script>",
                "company": "<b>c</b>",
                "key_figures": [{"label": "<i>l</i>", "value": "<u>1</u>"}],
            },
        )
        soup = _soup(html)
        for tag in ("script", "b", "i", "u"):
            self.assertIsNone(soup.find(tag))

    def test_odd_key_figures_are_ignored(self):
        for figures in (None, "junk", [None, "x", {}, {"label": "L"}], {"a": 1}):
            with self.subTest(figures=figures):
                soup = _soup(render_report("Body", {"title": "T", "key_figures": figures}))
                self.assertIn("Body", soup.text)
                self.assertNotIn("None", soup.text)

    def test_escaped_break_in_a_cell_is_a_break(self):
        # The agent templates escape every "<" a model writes before it reaches this site.
        soup = _soup(render_report("| A | B |\n|---|---|\n| a&lt;br>b &lt;script>x | 1 |", {"title": "T"}))
        self.assertEqual(len(soup.find_all("br")), 1)
        self.assertIn("<script>x", soup.text)

    def test_html_body_in_a_report_is_cleaned(self):
        soup = _soup(render_report('<p onclick="x()">Hi</p><script>1</script>', {"title": "T"}))
        self.assertIsNone(soup.script)
        self.assertNotIn("onclick", str(soup))
        self.assertIn("Hi", soup.text)


class TestSendEmail(BaseAssistantTest):
    def _sent(self, **arguments) -> str:
        from frappe_assistant_core.plugins.core.tools.send_email import SendEmail

        # Only the queueing is replaced: everything up to the body handed to Frappe is real.
        with patch("frappe.sendmail") as sendmail:
            out = SendEmail()._safe_execute({"recipients": ["a@example.com"], "subject": "Hi", **arguments})
        self.assertTrue(out["success"], out)
        return sendmail.call_args.kwargs["message"]

    def test_markdown_is_sent_as_a_letter(self):
        soup = _soup(self._sent(message="**Hi**\nBob"))
        self.assertEqual(soup.strong.text, "Hi")
        self.assertIsNone(soup.h1)

    def test_a_report_is_sent_in_the_report_design(self):
        soup = _soup(self._sent(message="**Hi**", report={"title": "Brief"}))
        self.assertEqual(soup.h1.text, "Brief")

    def test_a_report_without_a_title_is_a_letter(self):
        # Some models fill every optional field with empty values.
        for report in ({}, {"title": " ", "key_figures": []}):
            with self.subTest(report=report):
                self.assertIsNone(_soup(self._sent(message="Hi", report=report)).h1)


class TestMessagePreview(BaseAssistantTest):
    def _preview(self, tool="send_email", **kwargs) -> dict:
        from frappe_assistant_core.chat.api.message_preview import get_message_preview

        return get_message_preview(tool, **kwargs)

    def test_the_preview_is_the_email_that_is_sent(self):
        import json

        report = {"title": "Brief", "key_figures": [{"label": "Due", "value": "5"}]}
        # The card posts its arguments, so the report reaches the server as JSON text.
        out = self._preview(message="**Hi**", report=json.dumps(report))
        self.assertEqual(out["body_html"], render_report("**Hi**", report))
        self.assertTrue(out["is_report"])
        letter = self._preview(message="**Hi**")
        self.assertEqual(letter["body_html"], as_html_body("**Hi**"))
        self.assertFalse(letter["is_report"])

    def test_html_is_left_for_the_card_to_check(self):
        self.assertIsNone(self._preview(message="<p>Hi</p>")["body_html"])

    def test_no_message_no_body(self):
        self.assertIsNone(self._preview()["body_html"])
