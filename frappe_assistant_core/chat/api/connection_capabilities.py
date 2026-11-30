# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Proxies for what a connected MCP server offers beyond tools: skills and resources.

Every endpoint degrades rather than errors against an older AR or SDK: a missing
SDK method, or AR answering that it has no such endpoint, reads as
``supported: False`` so the UI can hide the surface instead of showing a failure.
"""

import base64
import binascii
import posixpath
import re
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
# Only these file types carry the source header; csv, json and xml stay parseable.
HEADER_EXTENSIONS = {".md", ".txt"}
TEXTUAL_APPLICATION_MIMES = {"application/json", "application/xml"}
HEADER_UNSAFE = re.compile(r'["<>\\ \x00-\x1f\x7f]')
CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


# Frappe answers a whitelisted method that does not exist with HTTP 417, exc_type
# ValidationError and this message (frappe/handler.py execute_cmd), not with a 404.
MISSING_METHOD_TEXT = "Failed to get method for command"

# AR's OAuth error codes whose fix is signing in again: the codes its
# _handle_oauth_error maps to re_authorize or complete_registration (api/prompts.py).
RECONNECT_ERROR_CODES = {
    "NO_REFRESH_TOKEN",
    "REFRESH_TOKEN_EXPIRED",
    "AUTH_FAILED",
    "MISSING_CLIENT_CREDENTIALS",
}


def _missing_on_ar(exc: ARAPIError) -> bool:
    """True when AR has no such endpoint: a 404, or Frappe's 417 for an unknown method."""
    status = getattr(exc, "status_code", None)
    if status == 404:
        return True
    if status != 417:
        return False
    data = getattr(exc, "response_data", None) or {}
    texts = (str(exc), str(data.get("exception") or ""), str(data.get("_server_messages") or ""))
    return any(MISSING_METHOD_TEXT in text for text in texts)


def _call_or_none(client: Any, method_name: str, **kwargs) -> Any:
    """Call one SDK method; None means this SDK or AR does not support it."""
    if not hasattr(client, method_name):
        return None
    try:
        return getattr(client, method_name)(**kwargs) or {}
    except ARAPIError as exc:
        if _missing_on_ar(exc):
            return None
        raise


def _in_band_error(payload: dict, server_name: str) -> dict | None:
    """An error AR reports in a 200 body: a top-level ``error`` (OAuth failures,
    RESOURCE_NOT_FOUND) or this server's entry in ``errors``. ``action_required``
    is True only when reconnecting is the fix."""
    failure = payload if payload.get("error") else None
    if failure is None:
        failure = next(
            (
                e
                for e in payload.get("errors") or []
                if isinstance(e, dict) and e.get("server") == server_name
            ),
            None,
        )
    if not failure:
        return None
    return {
        "error": failure.get("error") or _("{0} could not answer.").format(server_name),
        "action_required": failure.get("error_code") in RECONNECT_ERROR_CODES,
    }


@frappe.whitelist(methods=["GET"])
def list_connection_skills(server_name: str) -> dict:
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(client, "list_skills", user_id=user_id, server_name=server_name)
    if payload is None:
        return {"supported": False, "skills": []}
    result = {"supported": True, "skills": payload.get("skills") or []}
    # Absent on an AR that predates it; the UI tells "none stored" from "not reported".
    if payload.get("blocked_uris") is not None:
        result["blocked_uris"] = payload["blocked_uris"]
    return result


@frappe.whitelist(methods=["POST"])
def set_connection_skill_visibility(server_name: str, blocked_skills: list | None = None) -> dict:
    """Hide skills on one server; ``blocked_skills`` holds skill URIs, never names."""
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(
        client,
        "set_skill_visibility",
        user_id=user_id,
        server_name=server_name,
        blocked_skills=blocked_skills or [],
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
        client, "list_resources", user_id=user_id, server_name=server_name, cursor=cursor, query=query
    )
    if payload is None:
        return {"supported": False, "resources": [], "next_cursor": None}
    failure = _in_band_error(payload, server_name) or {}
    return {
        "supported": True,
        "resources": payload.get("resources") or [],
        "next_cursor": payload.get("nextCursor"),
        "error": failure.get("error"),
        "action_required": bool(failure.get("action_required")),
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


def _is_textual(mime_type: str) -> bool:
    return mime_type.startswith("text/") or mime_type in TEXTUAL_APPLICATION_MIMES


def _is_attachable_image(mime_type: str) -> bool:
    return mime_type.startswith("image/") and mime_type in EXTENSION_FOR_MIME


def _type_reason(mime_type: str) -> str:
    return _("{0} files cannot be attached, only text and PNG, JPEG, GIF or WebP images.").format(mime_type)


def _image_size_reason() -> str:
    return _("This image is larger than {0} MB, the limit for attaching images.").format(
        MAX_IMAGE_BYTES // (1024 * 1024)
    )


def _refuse_blob(blob: str, mime_type: str) -> str | None:
    """The reason a blob cannot be attached, or None when it is a valid image."""
    if mime_type.startswith("text/"):
        return _("A text resource arrived as binary data and cannot be attached.")
    if not _is_attachable_image(mime_type):
        return _type_reason(mime_type)
    try:
        decoded = base64.b64decode(blob, validate=True)
    except (binascii.Error, ValueError):
        return _("This image could not be read: its data is not valid base64.")
    if not decoded:
        return _("This resource is empty.")
    if len(decoded) > MAX_IMAGE_BYTES:
        return _image_size_reason()
    return None


def _refuse_missing_body(mime_type: str, size: Any) -> str:
    """Why a resource with neither text nor blob cannot be attached. AR sends a blob
    only for an image within its own cap, so a PDF or an oversized image arrives
    with empty content and is not "empty" at all."""
    if _is_textual(mime_type) or not size:
        return _("This resource is empty.")
    if not _is_attachable_image(mime_type):
        return _type_reason(mime_type)
    if size > MAX_IMAGE_BYTES:
        return _image_size_reason()
    return _("This image could not be read.")


@frappe.whitelist(methods=["POST"])
def read_connection_resource(server_name: str, uri: str, name: str | None = None) -> dict:
    """Fetch one resource and shape it for attaching to a chat message.

    ``name`` is the listing row's name, passed by the picker: AR's read carries none.
    """
    _assert_chat_access()
    user_id = _ar_user_id(frappe.session.user)
    client = _client()
    payload = _call_or_none(client, "read_resource", user_id=user_id, uri=uri, server_name=server_name)
    if payload is None:
        return _read_result(server_name, uri, supported=False)

    failure = _in_band_error(payload, server_name)
    if failure:
        reason = failure["error"]
        if failure["action_required"]:
            reason = f"{reason} {_('Reconnect {0} in Settings, Connections to read it.').format(server_name)}"
        return _read_result(server_name, uri, refused=reason)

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
        size = payload.get("size")
        refused = _refuse_missing_body(mime_type, size if isinstance(size, int) else 0)
        return _read_result(server_name, uri, refused=refused, **shaped)
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        return _read_result(
            server_name,
            uri,
            refused=_("This resource is larger than {0} KB, the limit for attaching text.").format(
                MAX_TEXT_BYTES // 1024
            ),
            **shaped,
        )
    if posixpath.splitext(shaped["file_name"])[1] not in HEADER_EXTENSIONS:
        # A header would shift a csv's header row and make json or xml invalid, so
        # these go as the server sent them. The assistant then learns the source
        # from the file name (the resource's own name) and the attachment itself.
        return _read_result(server_name, uri, text=text, **shaped)
    header = f'<!-- source: mcp server="{_header_value(server_name)}" uri="{_header_value(uri)}" -->\n'
    return _read_result(server_name, uri, text=header + text, **shaped)
