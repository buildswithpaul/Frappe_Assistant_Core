# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Flag names shared by the installer and the content lock; kept apart so neither imports the other."""

# Set by the installer while it writes records; read by the content lock on FAC Page, FAC Skill
# and Prompt Template.
INSTALLING_FLAG = "fac_marketplace_installing"
