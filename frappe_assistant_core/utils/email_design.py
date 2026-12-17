# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""
FACO's default email design, for the sanitised HTML ``message_body`` hands over.

Styles are inline and the layout is tables because email clients drop <style> blocks, flexbox and
grid. Fonts are the ones every client has.
"""

import html
import re
from typing import Any

from bs4 import BeautifulSoup
from frappe import _
from frappe.defaults import get_user_default
from frappe.utils import formatdate, nowdate

_SANS = "-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
_SERIF = "Georgia,'Times New Roman',serif"
_INK, _SOFT, _LINE, _ACCENT = "#1C1B17", "#5F5E57", "#E6E3DA", "#0F6E5C"
_PAGE, _TINT, _RULE = "#F6F5F1", "#EEF5F2", "#C9C6BC"

_LIST = f"margin:0 0 16px;padding-left:22px;font-size:15px;line-height:23px;color:{_INK}"
_STYLES = {
    "p": f"margin:0 0 16px;font-size:15px;line-height:24px;color:{_INK}",
    "h1": f"margin:28px 0 12px;font-family:{_SERIF};font-weight:normal;font-size:22px;line-height:28px;color:{_INK}",
    "h2": f"margin:28px 0 12px;font-family:{_SERIF};font-weight:normal;font-size:20px;line-height:26px;color:{_INK}",
    "h3": f"margin:22px 0 8px;font-weight:600;font-size:16px;line-height:22px;color:{_INK}",
    "ul": _LIST,
    "ol": _LIST,
    "li": "margin:0 0 8px",
    "table": "width:100%;border-collapse:collapse",
    "th": f"padding:8px 5px;font-size:13px;line-height:18px;font-weight:600;color:{_SOFT};"
    f"border-bottom:2px solid {_RULE};vertical-align:bottom",
    "td": f"padding:9px 5px;font-size:14px;line-height:20px;color:{_INK};"
    f"border-bottom:1px solid {_LINE};vertical-align:top",
    "blockquote": f"margin:20px 0;padding:14px 16px 1px;background-color:{_TINT};border-radius:6px",
    "hr": f"border:none;border-top:1px solid {_LINE};margin:22px 0",
    "a": f"color:{_ACCENT}",
    "pre": f"margin:0 0 16px;padding:12px;background-color:{_PAGE};border-radius:6px;white-space:pre-wrap;font-size:13px",
}
_STYLES.update(dict.fromkeys(("h4", "h5", "h6"), _STYLES["h3"]))
_REPORT_STYLES = {**_STYLES, "th": _STYLES["th"].replace(_RULE, _ACCENT)}

MAX_KEY_FIGURES = 4
# An amount, count or percentage, with an optional currency code or symbol in front.
_NUMBER = re.compile(r"^(?:[A-Z]{3}|[^\w\s(.-])?\s*[(+-]?\s*\d[\d,. ]*\)?\s*%?$")
_NO_VALUE = {"", "-", "–", "—"}


def letter(body: str) -> str:
    """A plain message, as if a person wrote it: no banner, title or logo."""
    return f'<div style="max-width:640px;font-family:{_SANS}">{_styled(body, _STYLES)}</div>'


def report_email(body: str, report: dict[str, Any]) -> str:
    """A branded report: company and date, title, key figures, then the body."""
    title = str(report["title"]).strip()
    company = report.get("company")
    # Left out, it is the user's company; blank means the report is not about one company.
    company = str((get_user_default("Company") if company is None else company) or "").strip()
    date = formatdate(nowdate(), "d MMMM yyyy")
    table = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"'
    heading = f"margin:0 0 14px;font-family:{_SERIF};font-weight:normal;font-size:28px;line-height:34px;color:{_INK}"
    return (
        f'{table} style="table-layout:fixed;background-color:{_PAGE}"><tr><td align="center" style="padding:28px 12px">'
        f'{table} style="table-layout:fixed;max-width:640px;font-family:{_SANS};text-align:left"><tr>'
        f'<td style="padding:0 4px 14px;font-size:15px;font-weight:600;color:{_ACCENT}">{html.escape(company)}</td>'
        f'<td align="right" style="padding:0 4px 14px;font-size:13px;color:{_SOFT}">{html.escape(date)}</td></tr>'
        f'<tr><td colspan="2" style="background-color:#FFFFFF;border:1px solid {_LINE};border-radius:10px;'
        f'padding:30px 24px 28px"><h1 style="{heading}">{html.escape(title)}</h1>'
        f"{_key_figures(report.get('key_figures'))}{_styled(_without_title(body, title), _REPORT_STYLES)}</td></tr>"
        f'<tr><td colspan="2" style="padding:18px 4px 0;font-size:13px;line-height:20px;color:{_SOFT}">'
        f"{html.escape(_('Prepared by FACO on {0}.').format(date))}</td></tr></table></td></tr></table>"
    )


def _key_figures(figures: Any) -> str:
    shown = [
        [str(f.get(key) or "").strip() for key in ("label", "value", "note")]
        for f in (figures if isinstance(figures, list) else [])
        if isinstance(f, dict) and str(f.get("value") or "").strip()
    ][:MAX_KEY_FIGURES]
    if not shown:
        return ""
    cells = "".join(_key_figure(*figure, width=100 // len(shown)) for figure in shown)
    return (
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
        f'style="border-collapse:collapse;margin:0 0 22px"><tr>{cells}</tr></table>'
    )


def _key_figure(label: str, value: str, note: str, width: int) -> str:
    small = f"font-size:13px;line-height:18px;color:{_SOFT}"
    return (
        f'<td width="{width}%" style="padding:14px 8px 14px 0;vertical-align:top;'
        f'border-top:2px solid {_ACCENT};border-bottom:1px solid {_LINE}">'
        f'<div style="{small}">{html.escape(label)}</div>'
        f'<div style="font-size:17px;line-height:26px;font-weight:600;color:{_INK}">{html.escape(value)}</div>'
        f'<div style="{small}">{html.escape(note)}</div></td>'
    )


def _without_title(body: str, title: str) -> str:
    """Drop an opening heading that repeats the report's title, with or without a date after it."""
    soup = BeautifulSoup(body, "html.parser")
    first = soup.find(True)
    if first and first.name in ("h1", "h2") and first.get_text().strip().lower().startswith(title.lower()):
        first.decompose()
    return str(soup)


def _styled(body: str, styles: dict[str, str]) -> str:
    soup = BeautifulSoup(body, "html.parser")
    for table in soup.find_all("table"):
        _align_numbers(table)
    for tag in soup.find_all(list(styles)):
        tag["style"] = styles[tag.name]
        if tag.name in ("th", "td"):
            align = tag.get("align") or "left"
            tag["style"] += f";text-align:{align}" + (";white-space:nowrap" if align == "right" else "")
    for table in soup.find_all("table"):
        # A table wider than a phone scrolls by itself instead of widening the whole email.
        table.wrap(soup.new_tag("div", style="overflow-x:auto;margin:4px 0 20px"))
    return str(soup)


def _align_numbers(table) -> None:
    """Right-align the columns that hold only numbers, unless the author set an alignment."""
    rows = [row.find_all(["th", "td"]) for row in table.find_all("tr")]
    if not rows or any(cell.has_attr("colspan") for row in rows for cell in row):
        return
    head, *body = rows
    for i, title in enumerate(head):
        column = [row[i] for row in body if i < len(row)]
        values = [cell.get_text().strip() for cell in column]
        if title.get("align") or not any(v not in _NO_VALUE for v in values):
            continue
        if all(v in _NO_VALUE or _NUMBER.match(v) for v in values):
            for cell in (title, *column):
                cell["align"] = "right"
