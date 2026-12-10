# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Flag names shared by the installer and the content lock; kept apart so neither imports the other."""

from collections.abc import Iterator
from contextlib import contextmanager

import frappe

# Set by the installer while it writes records; read by the content lock on FAC Page, FAC Skill
# and Prompt Template.
INSTALLING_FLAG = "fac_marketplace_installing"


@contextmanager
def installing() -> Iterator[None]:
    """Let the installer (and the block list, which suspends a pack's items) write pack records."""
    previous = frappe.flags.get(INSTALLING_FLAG)
    frappe.flags[INSTALLING_FLAG] = True
    try:
        yield
    finally:
        frappe.flags[INSTALLING_FLAG] = previous
