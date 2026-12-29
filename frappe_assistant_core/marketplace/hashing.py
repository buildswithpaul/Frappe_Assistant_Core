# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Content hashing for marketplace items. Pure: no database access."""

import hashlib
import json

from frappe.utils import cint

CONTENT_FIELDS: dict[str, list[str]] = {
    "FAC Page": ["html", "script", "style", "manifest"],
    "FAC Skill": [
        "title",
        "description",
        "content",
        "skill_type",
        "linked_tool",
        "category",
        "requires_app",
    ],
    "Prompt Template": ["title", "description", "template_content", "rendering_engine", "arguments"],
}

ARGUMENT_KEYS = (
    "argument_name",
    "argument_type",
    "is_required",
    "description",
    "default_value",
    "allowed_values",
)


def _normalise_arguments(arguments: list | None) -> list[dict]:
    # A saved record reads back an empty table, never None.
    rows = [{key: row.get(key) for key in ARGUMENT_KEYS} for row in arguments or []]
    for row in rows:
        # A Check column stores 0 for a missing or false value and 1 for true.
        row["is_required"] = cint(row["is_required"])
        # Hashed only when set, so a record installed without it keeps its hash.
        if not row["allowed_values"]:
            del row["allowed_values"]
    return rows


JSON_FIELDS = ("manifest",)


def content_hash(doctype: str, values: dict) -> str:
    """SHA-256 over the doctype's content fields; a missing field counts as None."""
    fields = {name: values.get(name) for name in CONTENT_FIELDS[doctype]}
    for name in JSON_FIELDS:
        if isinstance(fields.get(name), str):
            # A JSON field read back from the database arrives as its serialised string.
            fields[name] = json.loads(fields[name])
    if "arguments" in fields:
        fields["arguments"] = _normalise_arguments(fields["arguments"])
    payload = json.dumps(fields, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
