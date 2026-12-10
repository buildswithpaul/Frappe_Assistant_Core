# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Content hashing for marketplace items. Pure: no database access."""

import hashlib
import json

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

ARGUMENT_KEYS = ("argument_name", "argument_type", "required", "description", "default_value")


def _normalise_arguments(arguments: list | None) -> list[dict] | None:
    if arguments is None:
        return None
    return [{key: row.get(key) for key in ARGUMENT_KEYS} for row in arguments]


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
