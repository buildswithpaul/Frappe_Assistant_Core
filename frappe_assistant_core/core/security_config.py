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

"""
Security Configuration for Frappe Assistant Core

This module defines role-based access control, sensitive field filtering,
and security policies following Frappe Framework standards.
"""

from typing import Any, Dict, List, Optional, Set

import frappe
from frappe import _

# Basic Core tools available to ALL users (document permissions will control access)
BASIC_CORE_TOOLS = [
    # Essential document operations
    "document_create",
    "document_get",
    "document_update",
    "document_list",
    # Search and discovery
    "search_global",
    "search_doctype",
    "search_link",
    # Basic reporting
    "report_execute",
    "report_list",
    "report_columns",
    # Basic metadata
    "metadata_doctype",
    # Visualizations
    "create_visualization",
    # Basic analysis
    "analyze_frappe_data",
    # Basic workflow
    "workflow_status",
    "workflow_list",
]

# Role-based tool access matrix
ROLE_TOOL_ACCESS = {
    "System Manager": {
        # System Managers have access to ALL tools
        "allowed_tools": "*",  # Wildcard for all tools
        "restricted_tools": [],
        "description": "Full access to all assistant tools including dangerous operations",
    },
    "Assistant Admin": {
        "allowed_tools": [
            # All basic tools (inherited)
            *BASIC_CORE_TOOLS,
            # Administrative tools
            "metadata_permissions",
            "metadata_workflow",
            "tool_registry_list",
            "tool_registry_toggle",
            "audit_log_view",
            "workflow_action",
        ],
        "restricted_tools": [
            "execute_python_code",
            "query_and_analyze",
        ],
        "description": "Administrative access without code execution capabilities",
    },
    "Assistant User": {
        "allowed_tools": BASIC_CORE_TOOLS,
        "restricted_tools": [
            "execute_python_code",
            "query_and_analyze",
            "metadata_permissions",
            "metadata_workflow",
            "tool_registry_list",
            "tool_registry_toggle",
            "audit_log_view",
            "workflow_action",
        ],
        "description": "Basic business user access with document-level permissions",
    },
    # All other users (any role) get access to basic core tools
    "Default": {
        "allowed_tools": BASIC_CORE_TOOLS,
        "restricted_tools": [
            "execute_python_code",
            "query_and_analyze",
            "metadata_permissions",
            "metadata_workflow",
            "tool_registry_list",
            "tool_registry_toggle",
            "audit_log_view",
            "workflow_action",
        ],
        "description": "Basic tool access for all users - document permissions control actual access",
    },
}

# Sensitive fields that should be filtered based on user roles
SENSITIVE_FIELDS = {
    "all_doctypes": [
        "password",
        "new_password",
        "api_key",
        "api_secret",
        "secret_key",
        "private_key",
        "access_token",
        "refresh_token",
        "reset_password_key",
        "unsubscribe_key",
        "email_signature",
        "bank_account_no",
        "iban",
        "encryption_key",
    ],
    "User": [
        "password",
        "new_password",
        "api_key",
        "api_secret",
        "reset_password_key",
        "unsubscribe_key",
        "email_signature",
        "login_after",
        "user_type",
        "simultaneous_sessions",
        "restrict_ip",
        "last_password_reset_date",
        "last_login",
        "last_active",
        "login_before",
        "bypass_restrict_ip_check_if_2fa_enabled",
    ],
    "System Settings": [
        "password_reset_limit",
        "session_expiry",
        "session_expiry_mobile",
        "email_footer_address",
        "backup_path",
        "backup_path_db",
        "backup_path_files",
        "backup_path_private_files",
        "encryption_key",
    ],
    "Email Account": [
        "password",
        "smtp_password",
        "access_token",
        "refresh_token",
        "auth_method",
        "connected_app",
        "connected_user",
    ],
    "Integration Request": [
        "data",
        "output",
        "error",
        "headers",
    ],
    "OAuth Bearer Token": [
        "access_token",
        "refresh_token",
        "scopes",
        "expires_in",
    ],
    "Connected App": [
        "client_secret",
        "client_id",
        "redirect_uris",
    ],
    "Social Login Key": [
        "client_secret",
        "client_id",
        "base_url",
        "custom_base_url",
    ],
    "Google Settings": [
        "client_secret",
        "client_id",
    ],
    "LDAP Settings": [
        "password",
        "ldap_password",
    ],
    "Dropbox Settings": [
        "app_access_token",
        "access_token",
        "app_secret",
    ],
    "Google Drive": [
        "refresh_token",
        "access_token",
        "indexing_refresh_token",
        "indexing_access_token",
    ],
    "S3 File Attachment": [
        "access_key_id",
        "secret_access_key",
        "region_name",
        "bucket_name",
        "folder_name",
        "file_url",
        "is_private",
    ],
}

# Fields that should be hidden from Assistant Users but visible to admins
ADMIN_ONLY_FIELDS = {
    "all_doctypes": [
        "owner",
        "creation",
        "modified",
        "modified_by",
        "docstatus",
        "idx",
        "_user_tags",
        "_comments",
        "_assign",
        "_liked_by",
    ],
    "User": [
        "enabled",
        "user_type",
        "module_profile",
        "role_profile_name",
        "roles",
        "user_permissions",
        "block_modules",
        "home_settings",
        "defaults",
        "system_user",
        "allowed_in_mentions",
        "banner_image",
        "interest",
        "bio",
        "mute_sounds",
        "desk_theme",
        "simultaneous_sessions",
        "restrict_ip",
        "login_before",
        "login_after",
        "user_image",
        "logout_all_sessions",
        "reset_password_key",
        "last_password_reset_date",
        "last_login",
        "last_active",
        "login_attempts",
        "reCAPTCHA",
    ],
    "System Settings": "*",  # Hide all system settings from Assistant Users
    "Print Settings": "*",
    "Email Domain": "*",
    "Domain Settings": "*",
    "Energy Point Settings": "*",
    "Google Settings": "*",
    "LDAP Settings": "*",
    "OAuth Settings": "*",
    "Social Login Key": "*",
    "Dropbox Settings": "*",
}

SCRIPT_REPORT_TYPES = ("Query Report", "Script Report")

# DocTypes whose contents are executable code, or which define the schema and the
# permission model itself. Writing to any of these over MCP is a privilege-escalation
# or code-execution surface, so it stays blocked regardless of what DocPerms say.
#
# Reads are NOT blocked here: on a stock Frappe install every one of these DocTypes
# already grants `read` to System Manager / Script Manager only, so a blocklist adds
# nothing. It only ever fires when a site admin has deliberately granted read via a
# Custom DocPerm, i.e. against explicit intent. Read access is therefore left to
# frappe.has_permission(), which validate_document_access() calls a few lines down.
# See issue #249.
WRITE_PROTECTED_DOCTYPES = [
    # Code execution
    "Server Script",
    "Client Script",
    "Custom Script",
    "FAC Page",  # anyone may write their own personal page; see is_doctype_accessible
    # Schema and customization
    "DocType",
    "DocField",
    "DocPerm",
    "Custom Field",
    "Property Setter",
    "Customize Form",
    "Customize Form Field",
    # Security and permissions
    "Role",
    "Custom Role",
    "Role Permission",
    "Custom DocPerm",
    "User Permission",
    "DocShare",
    "Module Profile",
    "Role Profile",
    # Workflow definitions (control who may transition what)
    "Workflow",
    "Workflow State",
    "Workflow Transition",
]

# Permission types treated as mutating for the purposes of WRITE_PROTECTED_DOCTYPES.
WRITE_PERM_TYPES = frozenset({"write", "create", "delete", "submit", "cancel", "amend"})

# DEPRECATED: retained only so external plugins importing this name keep working.
# The read-side blocklist is no longer enforced - see WRITE_PROTECTED_DOCTYPES above.
RESTRICTED_DOCTYPES = {"Assistant User": list(WRITE_PROTECTED_DOCTYPES)}


def check_tool_access(user_role: str, tool_name: str) -> bool:
    """
    Check if a user role has access to a specific tool.

    Args:
        user_role: Role name (System Manager, Assistant Admin, Assistant User, or any other role)
        tool_name: Name of the tool to check access for

    Returns:
        bool: True if access is allowed, False otherwise
    """
    # Check if user_role is in our defined access matrix
    if user_role in ROLE_TOOL_ACCESS:
        role_config = ROLE_TOOL_ACCESS[user_role]
    else:
        # Use Default configuration for all other roles
        role_config = ROLE_TOOL_ACCESS["Default"]

    # System Manager has access to all tools
    if role_config["allowed_tools"] == "*":
        return True

    # Check if tool is explicitly restricted first
    if tool_name in role_config["restricted_tools"]:
        return False

    # Check if tool is explicitly allowed
    if tool_name in role_config["allowed_tools"]:
        return True

    return False


def get_allowed_tools(user_role: str) -> List[str]:
    """
    Get list of tools allowed for a specific user role.

    Args:
        user_role: Role name

    Returns:
        List of allowed tool names
    """
    if user_role not in ROLE_TOOL_ACCESS:
        return []

    role_config = ROLE_TOOL_ACCESS[user_role]

    if role_config["allowed_tools"] == "*":
        # Return all available tools for System Manager
        return ["*"]

    return role_config["allowed_tools"]


def filter_sensitive_fields(doc_dict: Dict[str, Any], doctype: str, user_role: str) -> Dict[str, Any]:
    """
    Filter out sensitive fields from document data based on user role.

    Args:
        doc_dict: Document data as dictionary
        doctype: DocType name
        user_role: User role name

    Returns:
        Filtered document dictionary
    """
    if user_role == "System Manager":
        return doc_dict  # System Manager can see all fields

    filtered_doc = doc_dict.copy()

    # Get sensitive fields for this doctype
    sensitive_fields = set()

    # Add global sensitive fields
    sensitive_fields.update(SENSITIVE_FIELDS.get("all_doctypes", []))

    # Add doctype-specific sensitive fields
    sensitive_fields.update(SENSITIVE_FIELDS.get(doctype, []))

    # Add admin-only fields for Assistant Users
    if user_role == "Assistant User":
        admin_fields = ADMIN_ONLY_FIELDS.get("all_doctypes", [])
        sensitive_fields.update(admin_fields)

        doctype_admin_fields = ADMIN_ONLY_FIELDS.get(doctype, [])
        if doctype_admin_fields == "*":
            # Hide all fields for completely restricted doctypes
            return {"error": "Access to this document type is restricted"}
        else:
            sensitive_fields.update(doctype_admin_fields)

    # Filter out sensitive fields
    for field in sensitive_fields:
        if field in filtered_doc:
            filtered_doc[field] = "***RESTRICTED***"

    return filtered_doc


def get_restricted_fields(doctype: str, user_role: str) -> Set[str]:
    """Fields the assistant may not write on ``doctype`` for ``user_role``.

    SENSITIVE_FIELDS apply to every role; ADMIN_ONLY_FIELDS (owner, creation,
    docstatus, ...) only to an Assistant User. create_document and
    update_document both resolve their parent *and* child-row restrictions
    here, so the two tools cannot drift apart again (issue #291).
    """
    restricted: Set[str] = set()
    restricted.update(SENSITIVE_FIELDS.get("all_doctypes", []))
    restricted.update(SENSITIVE_FIELDS.get(doctype, []))

    if user_role == "Assistant User":
        restricted.update(ADMIN_ONLY_FIELDS.get("all_doctypes", []))
        doctype_admin_fields = ADMIN_ONLY_FIELDS.get(doctype, [])
        if doctype_admin_fields != "*":
            restricted.update(doctype_admin_fields)

    return restricted


def get_child_table_parents(child_doctype: str, user: str, ptype: str = "read") -> List[Dict[str, str]]:
    """The doctypes that embed ``child_doctype`` as a table, as far as ``user`` may see.

    A child doctype has no permissions of its own: Frappe decides it through a
    parent (``has_permission(child, parent_doctype=...)``). Each candidate is put
    to that same check, so nothing is listed that the user could not reach, and
    the names of doctypes they cannot read are not disclosed.
    """
    from frappe.model import table_fields

    # DocField and Custom Field are schema, read here only to find candidates;
    # every candidate is filtered through frappe.has_permission below.
    candidates = {
        (row.parent, row.fieldname)
        for row in frappe.get_all(
            "DocField",
            filters={
                "parenttype": "DocType",
                "fieldtype": ["in", list(table_fields)],
                "options": child_doctype,
            },
            fields=["parent", "fieldname"],
        )
    }
    candidates.update(
        (row.dt, row.fieldname)
        for row in frappe.get_all(
            "Custom Field",
            filters={"fieldtype": ["in", list(table_fields)], "options": child_doctype},
            fields=["dt", "fieldname"],
        )
    )

    return [
        {"doctype": parent, "fieldname": fieldname}
        for parent, fieldname in sorted(candidates)
        if not frappe.is_table(parent)
        and frappe.has_permission(child_doctype, ptype, user=user, parent_doctype=parent)
    ]


def child_table_doctype_error(doctype: str, perm_type: str, user: str) -> Dict[str, Any]:
    """Refuse a direct operation on a child doctype, and say which parent to use instead."""
    parents = get_child_table_parents(doctype, user)
    via = ", ".join(f"{p['doctype']}.{p['fieldname']}" for p in parents)

    return {
        "success": False,
        "error": (
            f"{doctype} is a child table: its rows exist only inside a parent document, "
            f"so it cannot be used for '{perm_type}' on its own."
            + (f" It is a table on: {via}." if via else "")
        ),
        "error_type": "child_table_doctype",
        "doctype": doctype,
        "parent_doctypes": parents,
        "suggestion": (
            "Work through the parent document instead. To add or change rows, call "
            "update_document on the parent with the table field. Rows without a 'name' "
            "replace the whole table, so include the 'name' of existing rows you want to "
            "keep. Use get_document on the parent to read them. " + _child_filter_hint(doctype, parents)
        ),
    }


def _child_filter_hint(doctype: str, parents: List[Dict[str, str]]) -> str:
    """How to find parent records by a value in this child table, with one ready example."""
    names = [p["doctype"] for p in parents]
    parent = "User" if "User" in names else (names[0] if names else "<parent doctype>")
    return (
        "To find the parent records that have a value in this table (for example which users "
        f'hold a role), call list_documents on "{parent}" with filters '
        f'{{"{doctype}.<field>": "<value>"}}.'
    )


def is_doctype_accessible(
    doctype: str, user_role: str, perm_type: str = "read", user: Optional[str] = None
) -> bool:
    """
    Check whether a role may perform ``perm_type`` on ``doctype`` at the FAC layer.

    This is a coarse guard that runs *before* Frappe's own permission check, so it may
    only ever deny something Frappe would allow - never the reverse. It exists for one
    purpose: to keep MCP from writing to code-execution and schema/permission DocTypes
    even on a site whose DocPerms would permit it.

    Read access is always allowed through to frappe.has_permission(), which is the real
    control. See issue #249 for why the old read-side blocklist was removed.

    Args:
        doctype: DocType name
        user_role: User role name
        perm_type: Permission being requested (read, write, create, delete, ...)
        user: The user asking, the session user when omitted

    Returns:
        bool: True if FAC allows the operation to proceed to the Frappe permission check
    """
    if user_role == "System Manager":
        return True  # System Manager is trusted at this layer

    if perm_type not in WRITE_PERM_TYPES:
        return True  # Reads and anything non-mutating defer entirely to Frappe

    # A Desk user may build a FAC Page only they can open. FAC Page's has_permission hook and
    # validate refuse the rest (sharing, publishing, roles, someone else's page) on every write
    # path, so for Desk users this layer hands the decision to them.
    if doctype == "FAC Page":
        from frappe_assistant_core.assistant_core.doctype.fac_page.fac_page import is_desk_user

        return is_desk_user(user or frappe.session.user)

    return doctype not in WRITE_PROTECTED_DOCTYPES


def _write_protected_message(doctype: str) -> str:
    """Refusal for a write-protected doctype; Server Script also needs the Script Manager role."""
    if doctype == "Server Script":
        return _(
            "Changing {0} needs a System Manager with the Script Manager role. "
            "Ask one to make this change in Desk."
        ).format(doctype)
    return _("Changing {0} needs a System Manager. Ask one to make this change in Desk.").format(doctype)


def _missing_permission_message(perm_type: str, doctype: str, data: Any) -> str:
    """Say what is missing; scripts need the Script Manager role, which System Manager lacks."""
    report_type = data.get("report_type") if isinstance(data, dict) else None
    if doctype == "Server Script" or (doctype == "Report" and report_type in SCRIPT_REPORT_TYPES):
        return _("Working with {0} needs the Script Manager role, which your account does not have.").format(
            doctype
        )
    return _("Insufficient {0} permissions for {1}").format(perm_type, doctype)


def validate_document_access(
    user: str, doctype: str, name: str, perm_type: str = "read", data: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """
    Validate if a user can access a specific document with proper Frappe permission checking.

    Args:
        user: User name
        doctype: DocType name
        name: Document name
        perm_type: Permission type (read, write, create, delete, etc.)

    Returns:
        Dictionary with validation result
    """
    try:
        # Get user's primary role (includes Default for non-assistant users)
        primary_role = get_user_primary_role(user)

        # FAC-level guard: blocks writes to code-execution / schema DocTypes only.
        # Reads fall straight through to the Frappe permission check below.
        if not is_doctype_accessible(doctype, primary_role, perm_type, user):
            return {
                "success": False,
                "error": _write_protected_message(doctype),
                "error_type": "permission_error",
            }

        # A child row is only ever written through its parent, which is where the
        # parent's validation and docstatus rules run. Writing one directly skips
        # both, and Frappe lets Administrator do it before it reaches its own
        # child-table rule, so refuse every write here, for every user (#291).
        if perm_type in WRITE_PERM_TYPES and frappe.is_table(doctype):
            return child_table_doctype_error(doctype, perm_type, user)

        # Check Frappe DocType-level permissions - this is the primary security control
        if not frappe.has_permission(doctype, perm_type, user=user):
            # Frappe denies a child doctype checked without a parent. Reads keep that
            # decision, but say why instead of reporting a missing permission.
            if frappe.is_table(doctype):
                return child_table_doctype_error(doctype, perm_type, user)
            return {
                "success": False,
                "error": _missing_permission_message(perm_type, doctype, data),
                "error_type": "permission_error",
            }

        # Check document-level permissions (if document exists)
        if name:
            if not frappe.has_permission(doctype, perm_type, doc=name, user=user):
                return {
                    "success": False,
                    "error": f"Insufficient {perm_type} permissions for {doctype} {name}",
                }

            # Check if document is submitted and operation is write/delete
            if perm_type in ["write", "delete"]:
                try:
                    doc = frappe.get_doc(doctype, name)
                    if hasattr(doc, "docstatus") and doc.docstatus == 1:
                        if perm_type == "write":
                            meta = frappe.get_meta(doctype)
                            non_allowed_fields = []
                            for field in data.keys():
                                field_meta = meta.get_field(field)
                                if not field_meta or not field_meta.allow_on_submit:
                                    non_allowed_fields.append(field)
                            if non_allowed_fields:
                                return {
                                    "success": False,
                                    "error": f"Cannot modify submitted document {doctype} {name}",
                                }
                        elif perm_type == "delete":
                            return {
                                "success": False,
                                "error": f"Cannot delete submitted document {doctype} {name}",
                            }
                except Exception:
                    pass  # Document might not exist yet for create operations

        return {"success": True, "role": primary_role}

    except Exception as e:
        frappe.log_error(f"Error in validate_document_access: {str(e)}")
        return {"success": False, "error": "Permission validation failed"}


def get_user_primary_role(user: str) -> str:
    """
    Get the primary (highest privilege) role for a user.

    Args:
        user: User name

    Returns:
        Primary role name - specific assistant role or "Default" for all other users
    """
    user_roles = frappe.get_roles(user)

    # Check for specific assistant roles first (highest to lowest privilege)
    if "System Manager" in user_roles:
        return "System Manager"
    elif "Assistant Admin" in user_roles:
        return "Assistant Admin"
    elif "Assistant User" in user_roles:
        return "Assistant User"
    else:
        # All other users get basic tool access via Default role
        return "Default"


# Roles that may only find their own User record through FAC, even where a site's
# Role Permission Manager lets them read User.
SELF_ONLY_USER_ROLES = frozenset({"Assistant User", "Default"})


def scope_user_filters(doctype: str, user_role: str, filters: Any) -> Any:
    """`filters` narrowed to the caller's own User record when `user_role` may only see that one.

    Returns a new value; the caller's filters are left as they were. Dict filters stay a
    dict, as Frappe's own User link query (user_query) reads only a dict.
    """
    if doctype != "User" or user_role not in SELF_ONLY_USER_ROLES:
        return filters

    if isinstance(filters, (list, tuple)):
        return [*filters, ["User", "name", "=", frappe.session.user]]

    return {**(filters or {}), "name": frappe.session.user}


# DEPRECATED: audit_log_tool_access function removed
# Audit logging is now handled automatically by BaseTool._safe_execute
