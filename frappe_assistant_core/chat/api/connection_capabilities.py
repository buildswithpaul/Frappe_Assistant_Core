# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Proxies for what a connected MCP server offers beyond tools: skills and resources.

Every endpoint degrades rather than errors against an older AR or SDK: a missing
SDK method or a 404 from AR reads as ``supported: False`` so the UI can hide the
surface instead of showing a failure.
"""

import base64
import binascii
import posixpath
import re
from collections.abc import Callable
from typing import Any

import frappe
from assistant_runtime_sdk import ARAPIError
from frappe import _

from frappe_assistant_core.chat.api.auth import _ar_user_id
from frappe_assistant_core.chat.api.connections import _assert_chat_access, _client

MAX_TEXT_BYTES = 204_800
# Matches the cap AR applies to resource images (RESOURCE_IMAGE_MAX_BYTES), measured decoded.
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_FILE_STEM_CHARS = 120

# Every extension here is in ALLOWED_UPLOAD_EXTENSIONS (chat/api/settings/uploads.py),
# so the existing upload path accepts the file the picker produces.
EXTENSION_FOR_MIME = {
    "text/markdown": ".md",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/json": ".json",
    "application/xml": ".xml",
    "text/xml": ".xml",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
}
DEFAULT_MIME = "text/plain"
KNOWN_EXTENSIONS = set(EXTENSION_FOR_MIME.values())
HEADER_UNSAFE = re.compile(r'["<>\\ \x00-\x1f\x7f]')
CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


def _unsupported(exc: Exception) -> bool:
    """True when the SDK lacks the method or AR lacks the endpoint."""
    return isinstance(exc, AttributeError) or (
        isinstance(exc, ARAPIError) and getattr(exc, "status_code", None) == 404
    )


def _call_or_none(call: Callable[[], Any]) -> Any:
    """Run an SDK call; None means this SDK or AR does not support it."""
    try:
        return call() or {}
    except (AttributeError, ARAPIError) as exc:
        if _unsupported(exc):
            return None
        raise


@frappe.whitelist(methods=["GET"])
def list_connection_skills(server_name: str) -> dict:
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(lambda: client.list_skills(user_id=user_id, server_name=server_name))
    if payload is None:
        return {"supported": False, "skills": []}
    return {"supported": True, "skills": payload.get("skills") or []}


@frappe.whitelist(methods=["POST"])
def set_connection_skill_visibility(server_name: str, blocked_skills: list | None = None) -> dict:
    """Hide skills on one server; ``blocked_skills`` holds skill URIs, never names."""
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(
        lambda: client.set_skill_visibility(
            user_id=user_id, server_name=server_name, blocked_skills=blocked_skills or []
        )
    )
    if payload is None:
        return {"success": False, "supported": False}
    return {"success": True}


@frappe.whitelist(methods=["GET"])
def list_connection_resources(server_name: str, cursor: str | None = None, query: str | None = None) -> dict:
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(
        lambda: client.list_resources(user_id=user_id, server_name=server_name, cursor=cursor, query=query)
    )
    if payload is None:
        return {"supported": False, "resources": [], "next_cursor": None}
    return {
        "supported": True,
        "resources": payload.get("resources") or [],
        "next_cursor": payload.get("nextCursor"),
    }


def _normalise_mime(raw: str | None) -> str:
    return (raw or "").split(";")[0].strip().lower() or DEFAULT_MIME


def _file_name(name: str | None, uri: str, mime_type: str) -> str:
    """A safe file name: resource name (else the URI's last segment), no path, control
    characters or over-long stem, a known extension swapped for the mime's."""
    raw = CONTROL_CHARS.sub("", (name or "").replace("\\", "/"))
    stem = posixpath.basename(raw.rstrip("/")).strip()
    if not stem.strip("."):
        stem = CONTROL_CHARS.sub("", posixpath.basename(uri.rstrip("/"))).strip()
    if not stem.strip("."):
        stem = "resource"
    root, ext = posixpath.splitext(stem)
    if ext.lower() in KNOWN_EXTENSIONS and root:
        stem = root
    stem = stem[:MAX_FILE_STEM_CHARS]
    extension = EXTENSION_FOR_MIME.get(mime_type) or (".txt" if mime_type.startswith("text/") else "")
    return f"{stem}{extension}"


def _header_value(value: str) -> str:
    """Percent-encode only what could close the quote or comment, add a line or forge
    an attribute in the source header; everything else stays as the server sent it so
    the assistant reads back the exact address."""
    return HEADER_UNSAFE.sub(lambda m: f"%{ord(m.group()):02X}", value)


def _read_result(server_name: str, uri: str, **fields) -> dict:
    result = {
        "supported": True,
        "refused": None,
        "file_name": "",
        "mime_type": "",
        "text": None,
        "blob": None,
        "source": {"server": server_name, "uri": uri},
    }
    result.update(fields)
    return result


def _refuse_blob(blob: str, mime_type: str) -> str | None:
    """The reason a blob cannot be attached, or None when it is a valid image."""
    if mime_type.startswith("text/"):
        return _("A text resource arrived as binary data and cannot be attached.")
    if mime_type not in EXTENSION_FOR_MIME or not mime_type.startswith("image/"):
        return _("{0} files cannot be attached, only text and PNG, JPEG, GIF or WebP images.").format(
            mime_type
        )
    try:
        decoded = base64.b64decode(blob, validate=True)
    except (binascii.Error, ValueError):
        return _("This image could not be read: its data is not valid base64.")
    if not decoded:
        return _("This resource is empty.")
    if len(decoded) > MAX_IMAGE_BYTES:
        return _("This image is larger than {0} MB, the limit for attaching images.").format(
            MAX_IMAGE_BYTES // (1024 * 1024)
        )
    return None


@frappe.whitelist(methods=["POST"])
def read_connection_resource(server_name: str, uri: str, name: str | None = None) -> dict:
    """Fetch one resource and shape it for attaching to a chat message.

    ``name`` is the listing row's name, passed by the picker: AR's read carries none.
    """
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(lambda: client.read_resource(user_id=user_id, uri=uri, server_name=server_name))
    if payload is None:
        return _read_result(server_name, uri, supported=False)

    mime_type = _normalise_mime(payload.get("mimeType"))
    shaped = {"file_name": _file_name(name, uri, mime_type), "mime_type": mime_type}
    blob = payload.get("blob")
    text = payload.get("content")

    if blob is not None:
        refused = _refuse_blob(blob, mime_type)
        if refused:
            return _read_result(server_name, uri, refused=refused, **shaped)
        return _read_result(server_name, uri, blob=blob, **shaped)

    if not text:
        return _read_result(server_name, uri, refused=_("This resource is empty."), **shaped)
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        return _read_result(
            server_name,
            uri,
            refused=_("This resource is larger than {0} KB, the limit for attaching text.").format(
                MAX_TEXT_BYTES // 1024
            ),
            **shaped,
        )
    header = f'<!-- source: mcp server="{_header_value(server_name)}" uri="{_header_value(uri)}" -->\n'
    return _read_result(server_name, uri, text=header + text, **shaped)
