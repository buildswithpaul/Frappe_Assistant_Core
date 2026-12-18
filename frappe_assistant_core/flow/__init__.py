# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC inside Frappe Flow, the assistant built into Frappe v16.60+ (#35736).

Only this package imports ``frappe.flow``, and only inside functions, so FAC
still imports on Frappe v15 and on v16 sites without Flow.
"""

import importlib.util


def flow_installed() -> bool:
    """True on a Frappe that ships Flow."""
    return importlib.util.find_spec("frappe.flow") is not None
