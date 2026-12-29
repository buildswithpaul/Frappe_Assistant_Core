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

"""Run code as another user without disturbing the caller's request."""

from contextlib import contextmanager

import frappe


@contextmanager
def run_as(user: str):
    """Run the block as ``user`` and put the caller's whole request context back afterwards.

    ``frappe.set_user`` sets ``session.sid`` to the username and wipes ``session.data`` and
    ``form_dict``; Frappe persists that at request end and would log the caller out. This
    restores every field ``set_user`` touches, even on a raise.
    """
    local = frappe.local
    saved = {
        "user": local.session.user,
        "sid": local.session.sid,
        "data": local.session.data,
    }
    saved_local = {
        name: getattr(local, name, None)
        for name in ("form_dict", "cache", "user_perms", "role_permissions", "new_doc_templates")
    }

    # nosemgrep: frappe-setuser — the finally block below restores the caller's whole context
    frappe.set_user(user)
    try:
        yield
    finally:
        local.session.user = saved["user"]
        local.session.sid = saved["sid"]
        local.session.data = saved["data"]
        for name, value in saved_local.items():
            setattr(local, name, value)
