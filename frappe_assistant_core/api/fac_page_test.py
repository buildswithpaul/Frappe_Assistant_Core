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

"""What a FAC Page under test calls instead of the live API.

The caller's browser renders the page in a sandboxed frame and sends every call it makes here.
Reads run as the tested user inside a savepoint that is always rolled back; writes are only
checked and described, never run. Each call is logged against the test's token.
"""

from typing import Any

import frappe
from frappe import _

from frappe_assistant_core.api.fac_page import serve_page
from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import SHARED, SYSTEM_MANAGER
from frappe_assistant_core.utils.page_test_session import PAGE_TEST_READ_METHODS, load, record
from frappe_assistant_core.utils.page_test_writes import REFUSED, describe_write
from frappe_assistant_core.utils.user_context import run_as

_READ_SAVEPOINT = "fac_page_test_read"


def _session(token: str) -> dict:
    session = load(token)
    # Not frappe.only_for: on Frappe v15 it returns early whenever flags.in_test is set.
    if SYSTEM_MANAGER not in frappe.get_roles():
        frappe.throw(_("Only a System Manager can run a page test."), frappe.PermissionError)
    return session


def _log(token: str, entry: dict) -> None:
    """Log ``entry``, unless the test ended during the call: the call's own outcome still stands."""
    try:
        record(token, entry)
    except frappe.PermissionError:
        pass


@frappe.whitelist(methods=["POST"])
def page(token: str) -> dict:
    """The page as its tested user would get it once published, script included even for a draft."""
    session = _session(token)
    doc = frappe.get_doc("FAC Page", session["page"])
    if doc.visibility != SHARED:
        frappe.throw(_("Personal pages open for their owner only."), frappe.PermissionError)
    with run_as(session["user"]):
        return serve_page(doc, draft=False)


@frappe.whitelist(methods=["POST"])
def read(token: str, method: str, args: dict | None = None, step: int = 0) -> Any:
    """Run the read ``method`` as the tested user, with any rows it adds rolled back."""
    session = _session(token)
    if method not in PAGE_TEST_READ_METHODS:
        _log(token, {"step": step, "method": method, "outcome": REFUSED})
        frappe.throw(_("A page test cannot run {0} as a read.").format(method), frappe.PermissionError)

    outcome = "error"
    frappe.db.savepoint(_READ_SAVEPOINT)
    try:
        with run_as(session["user"]):
            fn = frappe.get_attr(method)
            frappe.is_whitelisted(fn)
            # reportview.get reads form_dict, which set_user emptied; a live GET fills it. run_as restores it.
            frappe.local.form_dict = frappe._dict(args or {})
            # nosemgrep: frappe-codeinjection-eval — method is one of PAGE_TEST_READ_METHODS, checked above
            result = frappe.call(fn, **(args or {}))
        outcome = "read"
        return result
    except frappe.PermissionError:
        outcome = REFUSED
        raise
    finally:
        # A read such as getdoc adds a View Log; the test leaves no row behind.
        frappe.db.rollback(save_point=_READ_SAVEPOINT)
        _log(token, {"step": step, "method": method, "outcome": outcome})


@frappe.whitelist(methods=["POST"])
def write(token: str, method: str, args: dict | None = None, step: int = 0) -> Any:
    """Say whether the tested user could make the write ``method`` asks for, without making it."""
    session = _session(token)
    with run_as(session["user"]):
        described = describe_write(method, args or {}, session["user"])
    entry = {key: value for key, value in described.items() if key != "reply" and value is not None}
    _log(token, {"step": step, **entry})
    if described["outcome"] == REFUSED:
        frappe.throw(described["reason"], frappe.PermissionError)
    return described["reply"]
