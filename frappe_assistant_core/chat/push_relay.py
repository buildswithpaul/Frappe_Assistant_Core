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

"""Hands FAC Cloud's notifications to this site's users."""

import frappe

ADMINS_CACHE_KEY = "fac_push_admins"


def is_cloud_admin(user: str | None = None) -> bool:
    """Whether FAC Cloud last named the user an admin of this tenant (Owner or Admin)."""
    return (user or frappe.session.user) in (frappe.cache.get_value(ADMINS_CACHE_KEY) or [])
