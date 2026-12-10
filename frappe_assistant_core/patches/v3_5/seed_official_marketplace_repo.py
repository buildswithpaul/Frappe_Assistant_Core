# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Sites that predate the marketplace get the official repo; after_install covers new ones."""

from frappe_assistant_core.marketplace.seed import ensure_official_repo


def execute():
    ensure_official_repo()
