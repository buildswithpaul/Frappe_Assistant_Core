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

"""Per-day use counts behind the marketplace usage report.

One row per (day, kind, item, user). Written only by marketplace/usage.py, which names the row
from that key so the primary key is the uniqueness key. `pack_key` is not part of that key: it
is set when the row is first written and kept on later additions.
"""

from frappe.model.document import Document


class FACUsageCount(Document):
    pass
