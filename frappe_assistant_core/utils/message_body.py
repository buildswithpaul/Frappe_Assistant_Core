# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""
A message tool's body, as the email or ticket reply that is sent.

Models write Markdown, so Markdown is rendered in FACO's default design (``email_design``): a plain
letter, or a report with a title and key figures. A body already written as HTML is the author's own
design and is sent as written. The approval card asks the server for the same rendering
(``chat/api/message_preview``), so the user approves what is sent.
"""

import re
from typing import Any

import nh3

from frappe_assistant_core.utils.email_design import letter, report_email

# Block elements only: models put a stray <br> or <b> inside Markdown, which is still Markdown.
_BLOCK_HTML = re.compile(r"</(?:p|div|table|ul|ol|h[1-6]|body|html|center|section)\s*>", re.IGNORECASE)

_EXTRAS = ["tables", "cuddled-lists", "break-on-newline", "tag-friendly", "strike", "fenced-code-blocks"]
_CODE = re.compile(r"(```.*?```|`[^`\n]*`)", re.DOTALL)
_INNER_UNDERSCORE = re.compile(r"(?<=[^\W_])_(?=[^\W_])")
_DASHES_UNDER_TEXT = re.compile(r"(?<=\S)\n[ \t]*-{3,}[ \t]*(?=\n|$)")
_TABLE_AFTER_TEXT = re.compile(
    r"^(?!\s*\|)(.*\S.*)\n(?=\s*\|.*\|[ \t]*\n\s*\|[ \t:|-]+\|[ \t]*$)", re.MULTILINE
)
_ESCAPED_BREAK = re.compile(r"&lt;br\s*/?(?:>|&gt;)", re.IGNORECASE)
_BREAK_AT_LINE_END = re.compile(r"<br\s*/?>[ \t]*\n", re.IGNORECASE)
_CELL_ALIGN = re.compile(r'<(th|td) style="text-align:\s*(left|right|center);?">')

_TAGS = {
    *("p", "br", "hr", "blockquote", "pre", "code", "h1", "h2", "h3", "h4", "h5", "h6"),
    *("ul", "ol", "li", "table", "thead", "tbody", "tfoot", "tr", "th", "td"),
    *("strong", "em", "b", "i", "u", "s", "del", "sub", "sup", "a", "span", "div"),
}
_ATTRIBUTES = {
    "a": {"href", "title"},
    "ol": {"start"},
    "th": {"align", "colspan", "rowspan"},
    "td": {"align", "colspan", "rowspan"},
}


def is_html(text: str) -> bool:
    """Whether the body is laid out in HTML, rather than Markdown or plain text."""
    return bool(_BLOCK_HTML.search(text or ""))


def as_html_body(text: str | None) -> str:
    """The body as a letter; HTML is left as it is."""
    text = text or ""
    # The wrapper keeps Frappe's mail path from reading the body as Markdown.
    return f"<div>{text}</div>" if is_html(text) else letter(_safe_html(text))


def render_report(text: str | None, report: dict[str, Any]) -> str:
    """The body in the report design, which wraps HTML too and so always cleans it."""
    return report_email(_safe_html(text or ""), report)


def is_report(report: Any) -> bool:
    """A report needs a title; some models send every optional field empty."""
    return isinstance(report, dict) and bool(str(report.get("title") or "").strip())


def _safe_html(text: str) -> str:
    return nh3.clean(
        text if is_html(text) else _markdown_to_html(text),
        tags=_TAGS,
        attributes=_ATTRIBUTES,
        url_schemes={"http", "https", "mailto", "tel"},
        strip_comments=True,
        link_rel=None,
    )


def _markdown_to_html(text: str) -> str:
    import markdown2

    text = _ESCAPED_BREAK.sub("<br>", text.replace("\r\n", "\n"))
    parts = _CODE.split(_BREAK_AT_LINE_END.sub("\n", text))
    # markdown2 reads file_name_x as emphasis and a line of dashes as a heading; keep both as typed.
    parts[::2] = [
        _TABLE_AFTER_TEXT.sub(
            r"\1\n\n", _DASHES_UNDER_TEXT.sub("\n\n---\n", _INNER_UNDERSCORE.sub("&#95;", part))
        )
        for part in parts[::2]
    ]
    return _CELL_ALIGN.sub(r'<\1 align="\2">', markdown2.markdown("".join(parts), extras=_EXTRAS).strip())
