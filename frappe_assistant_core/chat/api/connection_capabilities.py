# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Proxies for what a connected MCP server offers beyond tools: skills and resources.

Every endpoint degrades rather than errors against an older AR or SDK: a missing
SDK method or a 404 from AR reads as ``supported: False`` so the UI can hide the
surface instead of showing a failure.
"""

import posixpath
from collections.abc import Callable
from typing import Any

import frappe
from assistant_runtime_sdk import ARAPIError
from frappe import _

from frappe_assistant_core.chat.api.auth import _ar_user_id
from frappe_assistant_core.chat.api.connections import _assert_chat_access, _client

MAX_TEXT_BYTES = 204_800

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
    _client().set_skill_visibility(
        user_id=_ar_user_id(frappe.session.user),
        server_name=server_name,
        blocked_skills=blocked_skills or [],
    )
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


def _file_name(name: str | None, uri: str, mime_type: str) -> str:
    """Resource name (else the URI's last segment), extension swapped for the mime's."""
    stem = name or posixpath.basename(uri.rstrip("/")) or "resource"
    stem = posixpath.splitext(stem)[0] or stem
    extension = EXTENSION_FOR_MIME.get(mime_type) or (".txt" if mime_type.startswith("text/") else "")
    return f"{stem}{extension}"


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

    mime_type = payload.get("mimeType") or DEFAULT_MIME
    file_name = _file_name(name, uri, mime_type)
    shaped = {"file_name": file_name, "mime_type": mime_type}

    if payload.get("blob") is not None:
        if mime_type.startswith("image/"):
            return _read_result(server_name, uri, blob=payload["blob"], **shaped)
        return _read_result(
            server_name,
            uri,
            refused=_("{0} files cannot be attached, only text and images.").format(mime_type),
            **shaped,
        )

    text = payload.get("content") or ""
    if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
        return _read_result(
            server_name,
            uri,
            refused=_("This resource is larger than {0} KB, the limit for attaching text.").format(
                MAX_TEXT_BYTES // 1024
            ),
            **shaped,
        )
    header = f'<!-- source: mcp server="{server_name}" uri="{uri}" -->\n'
    return _read_result(server_name, uri, text=header + text, **shaped)
