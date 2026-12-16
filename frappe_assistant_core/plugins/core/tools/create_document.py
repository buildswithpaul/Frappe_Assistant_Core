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
Document Creation Tool for Core Plugin.
Creates new Frappe documents with validation and permissions.
"""

from typing import Any, Dict

import frappe
from frappe import _

from frappe_assistant_core.core.base_tool import BaseTool, exception_message, permission_error_result
from frappe_assistant_core.utils import document_batch
from frappe_assistant_core.utils.customisation import (
    customisation_result,
    desk_url,
    script_report_warning,
    server_script_code_guard,
    server_script_guard,
)
from frappe_assistant_core.utils.permissions import field_reader, unwritable_fieldnames
from frappe_assistant_core.utils.savepoint import (
    open_savepoint,
    release_savepoint,
    rollback_to_savepoint,
)
from frappe_assistant_core.utils.tax_template import apply_tax_template

from .batch import MODE_SCHEMA, batch_refusal, provided_keys, run_batch, run_validation
from .child_tables import ChildRowError, child_table_fields, normalize_child_rows, restricted_row_keys

# The submit after a create runs inside this savepoint, so a refused submit leaves the draft.
_SUBMIT_SAVEPOINT = "fac_create_document_submit"
# A validate_only dry run is rolled back to this savepoint.
_VALIDATE_SAVEPOINT = "fac_create_document_validate"


def _default_todo_allocation(doc: Any) -> None:
    """Allocate a ToDo that names nobody to the session user, if Frappe would refuse it otherwise.

    Before Frappe v16.32.0 / v15.119.0, a user may create a ToDo only when it names them
    (``allocated_to`` or ``assigned_by`` is that user), unless they hold a role, such as
    System Manager, that grants ToDo create. A non-admin user's plain "add a ToDo" therefore
    has to be a personal one; a ToDo Frappe already accepts is left exactly as it was written.

    From those releases the function changes nothing: frappe/frappe#41869 added
    ``or doc.owner == user`` to that rule, and a user owns every document they create.
    """
    if doc.doctype != "ToDo" or doc.allocated_to or doc.assigned_by:
        return

    if not doc.has_permission("create"):
        doc.allocated_to = frappe.session.user


def _not_applied(doc: Any, data: Dict[str, Any], table_fields: Dict[str, Any]) -> list:
    """The fields of ``data`` Frappe set to their defaults on insert, being above the user's
    write permlevel (Document.validate_higher_perm_levels). A new record's child rows keep what
    they were given, so only the record's own fields are checked (#390)."""
    return unwritable_fieldnames(doc, [field for field in data if field not in table_fields])


def _not_applied_note(not_applied: list) -> str:
    return _(
        "Not applied: {0}. You do not have permission to set these fields, so their default values were kept."
    ).format(", ".join(not_applied))


def _prepare_for_insert(doc: Any) -> None:
    """Run the steps ``Document.insert`` takes before ``validate``, in its order, without the insert.

    Controllers rely on them: Custom Field sets its fieldname in before_insert, and naming
    fills ``doc.name`` and the child rows' parents. check_if_latest sets the ``_action`` that
    link validation reads; the caller has already run check_permission. The methods exist on
    Frappe v15 and v16. The caller rolls back, which undoes the naming-series and naming-rule
    counters. It does not undo an autoincrement sequence: NEXTVAL is not transactional, so a
    dry run on an autoincrement doctype uses up one id, as a failed real insert does.
    """
    doc._set_defaults()
    doc.set_user_and_timestamp()
    doc.set_docstatus()
    doc.check_if_latest()
    doc._validate_links()
    doc.run_method("before_insert")
    doc.set_new_name()
    doc.set_parent_in_children()
    doc.validate_higher_perm_levels()
    doc.flags.in_insert = True
    # run_before_save_methods would also run before_save, which a dry run must not.
    if doc._action in ("save", "submit"):
        doc.run_method("before_validate")


class DocumentCreate(BaseTool):
    """
    Tool for creating new Frappe documents.

    Provides capabilities for:
    - Creating documents with field validation
    - Checking required fields
    - Handling permissions
    - Optional document submission
    """

    def __init__(self):
        super().__init__()
        self.name = "create_document"
        self.description = "Create new Frappe documents with proper validation and child table support. Supports all DocTypes including those with child tables. WORKFLOW: First use get_doctype_info to understand the DocType structure, identify required fields and child tables, then create the document with proper field values. Child tables must be provided as arrays of objects; a Table MultiSelect field also accepts an array of its link values (e.g. ['user@example.com']). Referenced records (customers, items, warehouses, etc.) must already exist in the system. Use exact field names as shown in DocType metadata. Error responses include specific guidance for resolution. Common use cases: creating Sales Orders with line items, Purchase Orders with items and taxes, customer records, inventory transactions. MANY RECORDS OF ONE DOCTYPE: pass 'records' (a list of field dicts, at most 100) instead of 'data'; for a single record send only 'data' and omit 'records'. RECORDS OF SEVERAL DOCTYPES AT ONCE: instead of doctype and data, pass documents, a list of {doctype, data} (up to 100): one approval for all, and all are created or none. Customisations (Custom Field, Property Setter, Server Script, Role, Workflow and the like) and records that change the database schema (Inventory Dimension, Accounting Dimension) are not for a list: create them one at a time, each with doctype and data. Show the user the records as a table first; the approval card then lists each one. A failure names the record and why. records and documents are not a way to import a user's file: a file goes through the import tools (start_import_session, dry_run_import, start_import), and if they fail, stop and tell the user what failed; never create the file's records here instead. The one exception is a session's missing masters, with import_session."
        self.requires_permission = None  # Permission checked dynamically per DocType
        # With import_session, the records and errors carry names from the user's file (#34003).
        self.untrusted_fields = ("error", "problems", "created", "documents")

        self.inputSchema = {
            "type": "object",
            "properties": {
                "doctype": {
                    "type": "string",
                    "description": "The Frappe DocType name (e.g., 'Customer', 'Sales Invoice', 'Item', 'User'). Must match exact DocType name in system.",
                },
                "data": {
                    "type": "object",
                    "description": "Document field data as key-value pairs. Include all required fields for the doctype. Example: {'customer_name': 'ABC Corp', 'customer_type': 'Company'}",
                },
                "records": {
                    "type": "array",
                    "items": {"type": "object"},
                    "description": "Instead of 'data': several records to create, each a field dict like 'data'. Each is checked as a single create would be. Omit for a single record.",
                },
                "mode": MODE_SCHEMA,
                "submit": {
                    "type": "boolean",
                    "default": False,
                    "description": "Whether to submit the document after creation (for submittable doctypes like Sales Invoice). Use true only when explicitly requested. If the DocType has an active Workflow, the document is created as a draft instead; move it on with run_workflow.",
                },
                "validate_only": {
                    "type": "boolean",
                    "default": False,
                    "description": "Run the document's validation without saving. Checks permissions and validation rules; it does not check mandatory fields.",
                },
                "documents": {
                    "type": "array",
                    "description": "Several records in one call, instead of doctype and data: each {doctype, data}, created in order (a parent before its children). All are created or none. Not with submit. Customisations and records that change the database schema are refused here: create them one at a time.",
                    "items": {
                        "type": "object",
                        "properties": {"doctype": {"type": "string"}, "data": {"type": "object"}},
                        "required": ["doctype", "data"],
                    },
                },
                "import_session": {
                    "type": "string",
                    "description": "With documents: the import session whose missing masters these are (dry_run_import's masters_plan). They are checked against it and listed on it.",
                },
                "planned_masters": {
                    "type": "object",
                    "description": 'With import_session, instead of documents: create every missing master the session\'s latest check planned (masters_plan), as planned, in one approval. {count: how many masters_plan has, so the card shows it; shared: {DocType: {field: value}} added to each of that DocType, only a party\'s group or territory, e.g. {"Customer": {"customer_group": "Commercial", "territory": "India"}}}. Use it when there are more than a few.',
                    "properties": {"count": {"type": "integer"}, "shared": {"type": "object"}},
                },
            },
            "required": [],
        }

    def execute(self, arguments: Dict[str, Any]) -> Dict[str, Any]:
        """Create one document from ``data``, several of one DocType from ``records``, or, with
        ``documents``, records of several DocTypes in one call"""
        if (
            arguments.get("documents") == []
            and not arguments.get("doctype")
            and not document_batch.given(arguments.get("data"))
        ):
            # A masters batch with nothing missing: say so, not "pass doctype and data".
            return {"success": False, "error": _("documents is empty: nothing to create.")}
        if document_batch.given(arguments.get("planned_masters")):
            if document_batch.given(arguments.get("documents")) or not document_batch.given(
                arguments.get("import_session")
            ):
                return {
                    "success": False,
                    "error": (
                        # live, 2026-11-20: sent with "session", and told about documents it hadn't sent
                        _("planned_masters goes with import_session (the session's id), not session.")
                        if document_batch.given(arguments.get("session"))
                        else _("planned_masters goes with import_session, instead of documents.")
                    ),
                }
            return self._execute_many(arguments)
        if document_batch.given(arguments.get("import_session")) and not document_batch.given(
            arguments.get("documents")
        ):
            # One missing master of an import: checked and linked like a list of one.
            arguments = {
                **arguments,
                "documents": [{"doctype": arguments.get("doctype"), "data": arguments.get("data")}],
                "doctype": None,
                "data": None,
            }
        if document_batch.given(arguments.get("documents")):
            return self._execute_many(arguments)

        doctype = arguments.get("doctype")
        if not doctype:
            return {
                "success": False,
                "error": _(
                    "Pass doctype and data for one record, records for several of one DocType, "
                    "or documents for several."
                ),
            }
        submit = arguments.get("submit", False)
        validate_only = arguments.get("validate_only", False)

        if not provided_keys(arguments, ("records",)):
            if "data" not in arguments:
                return {
                    "success": False,
                    "error": _(
                        "Pass doctype and data for one record, records for several of one DocType, "
                        "or documents for several."
                    ),
                    "doctype": doctype,
                }
            return self._create_one(doctype, arguments["data"], submit, validate_only)
        if document_batch.given(arguments.get("data")):
            return {
                "success": False,
                "error": _("Pass 'data' for one record or 'records' for several, not both."),
                "doctype": doctype,
            }

        records = arguments["records"]
        refusal = batch_refusal(doctype, records, "records", arguments.get("mode", "all_or_nothing"))
        if refusal:
            return refusal
        if not all(isinstance(record, dict) for record in records):
            return {
                "success": False,
                "error": _("Each item in 'records' must be a field dict."),
                "doctype": doctype,
            }

        def label(index: int, record: Dict[str, Any]) -> str:
            return _("Record {0}").format(index + 1)

        if validate_only:
            return run_validation(
                doctype, records, lambda record: self._create_one(doctype, record, False, True), label
            )
        return run_batch(
            doctype,
            records,
            lambda record: self._create_one(doctype, record, submit, False),
            label,
            arguments.get("mode", "all_or_nothing"),
        )

    def _create_one(
        self, doctype: str, data: Dict[str, Any], submit: bool, validate_only: bool
    ) -> Dict[str, Any]:
        """Create a new document"""
        refused = document_batch.internal_keys_refusal(doctype, data)
        if refused:
            return refused
        # Import security validation
        from frappe_assistant_core.core.security_config import (
            filter_sensitive_fields,
            get_restricted_fields,
            validate_document_access,
        )

        # Validate document access with comprehensive permission checking
        validation_result = validate_document_access(
            user=frappe.session.user,
            doctype=doctype,
            name=None,  # No specific document for create operation
            perm_type="create",
            data=data,
        )

        if not validation_result["success"]:
            return validation_result

        user_role = validation_result["role"]

        try:
            # Fields this role may not set; child rows are screened against their own doctype below
            restricted_fields = get_restricted_fields(doctype, user_role)

            # Check for attempts to set restricted fields
            restricted_fields_attempted = [field for field in data.keys() if field in restricted_fields]
            if restricted_fields_attempted:
                result = {
                    "success": False,
                    "error": f"Cannot set restricted fields: {', '.join(restricted_fields_attempted)}. These fields require higher privileges.",
                }
                return result

            # Enhanced submit permission checking based on user role
            if submit:
                # Check if user has submit permission for this doctype
                if not frappe.has_permission(doctype, "submit"):
                    result = {
                        "success": False,
                        "error": f"Insufficient permissions to submit {doctype} documents. Current user: {frappe.session.user}",
                    }
                    return result

                # Additional role-based restrictions
                if user_role in ["Assistant User", "Default"]:
                    # For basic users, check if they have explicit submit permission
                    # This allows proper role-based access while maintaining security
                    user_roles = frappe.get_roles(frappe.session.user)
                    meta = frappe.get_meta(doctype)

                    # Check if any of the user's roles have submit permission
                    can_submit = False
                    for perm in meta.permissions:
                        if perm.role in user_roles and perm.submit:
                            can_submit = True
                            break

                    if not can_submit:
                        result = {
                            "success": False,
                            "error": f"Your role does not have submit permission for {doctype} documents. Document will be saved as draft.",
                        }
                        # Don't return error, just disable submit
                        submit = False

            # Get DocType metadata for proper field handling. Table and Table MultiSelect
            # are both child tables; matching only "Table" left a Table MultiSelect value
            # to be set raw, and the insert failed on .is_new() (#291).
            meta = frappe.get_meta(doctype)
            table_fields = child_table_fields(meta)

            # Build and screen every child table before touching the document. Frappe
            # keeps a new row's own owner and creation, so an unscreened row could
            # forge them; rows answer to their child doctype's restricted fields.
            child_rows = {}
            for field, value in data.items():
                if field not in table_fields:
                    continue
                rows = normalize_child_rows(table_fields[field], value)
                child_doctype = table_fields[field].options
                violating = restricted_row_keys(rows, get_restricted_fields(child_doctype, user_role))
                if violating:
                    return {
                        "success": False,
                        "error": (
                            f"Cannot set restricted child-table fields: {', '.join(violating)} "
                            f"in {child_doctype}. These fields require higher privileges."
                        ),
                        "field": field,
                    }
                child_rows[field] = rows

            refusal = server_script_guard(doctype, data) or server_script_code_guard(doctype, data)
            if refusal:
                return refusal

            # Create document
            doc = frappe.new_doc(doctype)

            for field, value in data.items():
                if field in child_rows:
                    for row in child_rows[field]:
                        # append writes into the dict it is given; child_rows stays the input
                        doc.append(field, dict(row))
                else:
                    setattr(doc, field, value)

            _default_todo_allocation(doc)
            apply_tax_template(doc, data)

            # Required-field checks are deferred to Frappe's own validation pipeline
            # via doc.insert()/doc.run_method("validate"). A pre-flight check here is
            # unreliable: many "reqd" fields (e.g. Quotation.conversion_rate,
            # price_list_currency, plc_conversion_rate) are populated by the
            # doctype controller's set_missing_values() during validate(), which has
            # not yet run when we'd inspect doc.get(f). MandatoryError is caught
            # below and translated into the same structured error shape.

            # Handle validation-only mode
            if validate_only:
                # validate() can write (a Property Setter deletes its predecessors, a Workflow
                # deactivates its siblings, scripts and hooks run), so the dry run is undone
                # whatever the outcome. Work Frappe queued for the commit is unwound with it.
                marks = open_savepoint(_VALIDATE_SAVEPOINT)
                try:
                    # insert() refuses a document this user may not create, so say so here
                    # instead of reporting a validation the real create would then fail.
                    doc.check_permission("create")
                    _prepare_for_insert(doc)
                    doc.run_method("validate")
                finally:
                    rollback_to_savepoint(_VALIDATE_SAVEPOINT, marks, doctype, doc.name)

                not_applied = _not_applied(doc, data, table_fields)
                result = {
                    "success": True,
                    "validation_passed": True,
                    "doctype": doctype,
                    "message": f"{doctype} data validation passed successfully",
                    "fields_validated": [field for field in data if field not in not_applied],
                    "child_tables": list(table_fields.keys()) if table_fields else [],
                    "next_step": "Use create_document with validate_only=false to actually create the document",
                }
                if not_applied:
                    result["not_applied_fields"] = not_applied
                    result["message"] = f"{result['message']}. {_not_applied_note(not_applied)}"
                return result

            # Capture input child-table values for post-save comparison (issue #181).
            # The normalized rows, so a Table MultiSelect value compares as its row.
            input_child_values = child_rows

            # Save document
            doc.insert()
            # After the insert, so a field a hook let through (ignore_permlevel_for_fields) counts.
            not_applied = _not_applied(doc, data, table_fields)
            # Check for silently overridden field values
            warnings = []
            for field, input_rows in input_child_values.items():
                saved_rows = doc.get(field) or []
                # A value the user may not read is not reported back, nor that it changed (#390).
                can_read = field_reader(
                    frappe.get_meta(table_fields[field].options), user_role, parenttype=doctype
                )
                for idx, input_row in enumerate(input_rows):
                    if idx >= len(saved_rows):
                        break
                    saved_row = saved_rows[idx]
                    for key, input_val in input_row.items():
                        if not can_read(key):
                            continue
                        saved_val = getattr(saved_row, key, None)
                        if saved_val is not None and str(saved_val) != str(input_val):
                            # Skip numeric false positives (1 vs 1.0, 100 vs 100.0)
                            try:
                                if float(str(saved_val)) == float(str(input_val)):
                                    continue
                            except (ValueError, TypeError):
                                pass
                            warnings.append(
                                {
                                    "child_table": field,
                                    "row_idx": idx,
                                    "field": key,
                                    "requested": input_val,
                                    "saved": str(saved_val),
                                    "reason": "Value was overridden by ERPNext validation logic",
                                }
                            )
            # Initialize result with basic information
            result = {
                "success": True,
                "name": doc.name,
                "doctype": doctype,
                "docstatus": doc.docstatus,
                "owner": doc.owner,
                "creation": str(doc.creation),
                "url": desk_url(doctype, doc.name),
                "submitted": False,
                "can_submit": False,
            }
            result.update(
                customisation_result(doctype, doc, script_report_warning(doctype, data, current=doc))
            )

            # Submit if requested and allowed
            from frappe.model.workflow import get_workflow_name

            workflow_name = get_workflow_name(doctype) if submit and doc.docstatus == 0 else None
            if workflow_name:
                # Submitting directly skips the workflow's approval steps: Frappe validates the
                # workflow before it sets the submitted state. The draft goes through run_workflow.
                submit_error = (
                    f"{doctype} has an active Workflow ('{workflow_name}'), so it is submitted "
                    "through the workflow, not directly"
                )
                result["message"] = f"{doctype} '{doc.name}' created as draft. Not submitted: {submit_error}"
                result["submit_error"] = submit_error
                result["workflow"] = workflow_name
                result["suggestion"] = (
                    f"Use run_workflow on {doctype} '{doc.name}' to move it through its workflow."
                )
            elif submit and doc.docstatus == 0:
                # Frappe writes docstatus=1 before on_submit, so without this a submit refused
                # partway would be committed as a submitted document with half its postings,
                # under a message that says it is a draft.
                marks = open_savepoint(_SUBMIT_SAVEPOINT)
                try:
                    doc.submit()
                except Exception as e:
                    rollback_to_savepoint(_SUBMIT_SAVEPOINT, marks, doctype, doc.name)
                    doc.reload()
                    submit_error = exception_message(e)
                    result["message"] = (
                        f"{doctype} '{doc.name}' created as draft. Submit failed: {submit_error}"
                    )
                    result["submit_error"] = submit_error
                else:
                    release_savepoint(_SUBMIT_SAVEPOINT)
                    result["submitted"] = True
                    result["docstatus"] = 1
                    result["message"] = f"{doctype} '{doc.name}' created and submitted successfully"
            else:
                result["message"] = f"{doctype} '{doc.name}' created successfully as draft"

            # Check if user can submit this document later
            if doc.docstatus == 0:  # Only for draft documents
                try:
                    result["can_submit"] = frappe.has_permission(doctype, "submit", doc=doc.name)
                except Exception:
                    result["can_submit"] = False

            # Add workflow information if available
            if hasattr(doc, "workflow_state") and doc.workflow_state:
                result["workflow_state"] = doc.workflow_state

            # Add useful next steps information
            if doc.docstatus == 0:
                result["next_steps"] = [
                    "Document is in draft state",
                    "You can update this document using document_update tool",
                    f"Submit permission: {'Available' if result['can_submit'] else 'Not available'}",
                ]
            else:
                result["next_steps"] = [
                    "Document is submitted and cannot be modified",
                    "Use document_get to view the submitted document",
                ]

            if not_applied:
                result["not_applied_fields"] = not_applied
                result["message"] = f"{result['message']}. {_not_applied_note(not_applied)}"

            # Add warnings if any fields were silently overridden
            if warnings:
                result["warnings"] = warnings

            return result

        except ChildRowError as e:
            return {**e.as_result(), "doctype": doctype}
        except frappe.MandatoryError as e:
            # Frappe raises MandatoryError after set_missing_values() has run, so the
            # missing fieldnames here are genuine — not the false positives we'd see
            # from a pre-flight `reqd`-flag check on the raw input. Format:
            #   "[<doctype>, <name>]: <fieldname1>, <fieldname2>, ..."
            # Don't bind `_` here — `_` is the translation function imported at
            # module scope. Any local `_ = ...` would shadow it for the entire
            # function body, raising UnboundLocalError at the later `_("...")`
            # call inside the generic-Exception branch on paths that route
            # through the function before reaching that local assignment.
            error_msg = str(e)
            try:
                fields_part = error_msg.partition(": ")[2]
                missing = [f.strip() for f in fields_part.split(",") if f.strip()]
            except Exception:
                missing = []

            return {
                "success": False,
                "error": (
                    f"Missing required fields: {', '.join(missing)}"
                    if missing
                    else f"Missing required fields. Raw error: {error_msg}"
                ),
                "error_type": "missing_required_field",
                "doctype": doctype,
                "missing_fields": missing,
                "provided_fields": list(data.keys()),
                "suggestion": (
                    f"Use get_doctype_info tool with doctype='{doctype}' to see all required "
                    f"fields and supply values for: {', '.join(missing)}."
                    if missing
                    else f"Use get_doctype_info tool with doctype='{doctype}' to see all required fields."
                ),
            }
        except frappe.PermissionError as e:
            # Frappe raises this with no message and keeps the reason in
            # frappe.flags.error_message; exception_message() recovers it.
            error_msg = exception_message(e, _("Insufficient permission to create {0}").format(doctype))
            if not validate_only:
                frappe.log_error(
                    title=_("Document Creation Error"), message=f"Error creating {doctype}: {error_msg}"
                )

            return permission_error_result(doctype, error_msg)
        except Exception as e:
            error_msg = exception_message(e)
            # A dry run refused by validation is the answer the caller asked for, not a fault.
            if not (validate_only and isinstance(e, frappe.ValidationError)):
                frappe.log_error(
                    title=_("Document Creation Error"), message=f"Error creating {doctype}: {error_msg}"
                )

            # Provide specific guidance based on error type
            result = {"success": False, "error": error_msg, "doctype": doctype}

            # Add specific guidance for common errors
            if "'dict' object has no attribute 'is_new'" in error_msg:
                result.update(
                    {
                        "error_type": "child_table_handling_error",
                        "guidance": "This error occurs when child table data is not properly formatted. Child tables require lists of dictionaries; a Table MultiSelect also accepts a list of its link values.",
                        "suggestion": f"1. Use get_doctype_info tool with doctype='{doctype}' to see child table fields\n2. Ensure child table fields are formatted as lists of dictionaries\n3. Example: {{'items': [{{'item_code': 'ITEM001', 'qty': 10}}]}}",
                        # Fieldnames: DocField objects reach the client as their str() repr
                        "child_tables": list(child_table_fields(frappe.get_meta(doctype))) if doctype else [],
                    }
                )
            elif "does not exist" in error_msg.lower():
                result.update(
                    {
                        "error_type": "validation_error",
                        "guidance": "Referenced record does not exist in the system.",
                        "suggestion": "1. Verify that referenced records (like customers, items, suppliers) exist\n2. Use search_documents tool to find correct record names\n3. Check spelling and exact names",
                    }
                )
            elif "permission" in error_msg.lower():
                return permission_error_result(doctype, error_msg)
            else:
                result.update(
                    {
                        "error_type": "general_error",
                        "guidance": "Document creation failed due to validation or system error.",
                        "suggestion": f"1. Use get_doctype_info tool with doctype='{doctype}' to understand field requirements\n2. Verify all field values are valid\n3. Check that referenced records exist",
                    }
                )

            # Log failed creation
            return result

    # -- several documents in one call ------------------------------------------------------

    def _execute_many(self, arguments: Dict[str, Any]) -> Dict[str, Any]:
        """Create ``documents`` in one call: checked first, then all created or none. With
        ``import_session`` they must be that session's missing masters, and are listed on it."""
        from frappe_assistant_core.utils import import_fixes
        from frappe_assistant_core.utils.import_mapping import SESSION_DOCTYPE, load_session
        from frappe_assistant_core.utils.one_at_a_time import StillRunning, one_at_a_time

        session_name = arguments.get("import_session")
        session = None
        try:
            planned = arguments.get("planned_masters")
            documents = (
                None
                if document_batch.given(planned)
                else document_batch.read_documents(arguments, ("doctype", "data"), with_name=False)
            )
            if arguments.get("submit"):
                raise document_batch.BatchProblem(
                    _("submit is for one document at a time. Create the list as drafts, then submit each.")
                )
            if document_batch.given(session_name):
                session = load_session(session_name)
                if documents is None:
                    documents = import_fixes.planned_documents(session, planned)
                documents = import_fixes.check_masters(session, documents)
            document_batch.check_access(documents, "create")
            if arguments.get("validate_only"):
                return self._validate_many(documents)

            def create_one(entry):
                if session:
                    return import_fixes.create_master(entry)
                return self.execute({"doctype": entry["doctype"], "data": dict(entry["data"])})

            after = (lambda results: import_fixes.link_created(session, results)) if session else None
            if session:
                with one_at_a_time("masters", session.name):
                    results = document_batch.write_all(documents, create_one, _("created"), after)
            else:
                results = document_batch.write_all(documents, create_one, _("created"), after)
        except StillRunning as e:
            return e.result()
        except import_fixes.CreatedBefore as e:
            return {"success": True, "created": [], "created_before": e.count, "message": str(e)}
        except import_fixes.FixProblems as e:
            return {"success": False, "error": str(e), "problems": e.problems}
        except import_fixes.FixProblem as e:
            return {"success": False, "error": str(e)}
        except document_batch.BatchProblem as e:
            if e.written:
                # The batch was undone, with the Error Log the failed record wrote: keep one.
                frappe.log_error(title=_("Document Creation Error"), message=str(e))
            return e.as_result()
        except frappe.DoesNotExistError as e:
            if session is None and document_batch.given(session_name):
                return {"success": False, "error": _("Import session '{0}' not found.").format(session_name)}
            return {"success": False, "error": exception_message(e)}
        except frappe.PermissionError as e:
            if session is None and document_batch.given(session_name):
                return permission_error_result(SESSION_DOCTYPE, exception_message(e), name=session_name)
            return permission_error_result("", exception_message(e))
        except Exception as e:
            frappe.log_error(title=_("Document Creation Error"), message=frappe.get_traceback())
            return {"success": False, "error": exception_message(e)}

        created = [{"doctype": r["doctype"], "name": r["name"]} for r in results]
        message = _("Created {0}.").format(
            _("1 record") if len(created) == 1 else _("{0} records").format(len(created))
        )
        if session:
            message += " " + _(
                "Linked to import session {0}. Check the file again with dry_run_import."
            ).format(session.name)
        return {"success": True, "created": created, "message": message}

    def _validate_many(self, documents) -> Dict[str, Any]:
        """validate_only for a list: each record validated on its own, none created. A record
        that needs another one in the list (a child under a new parent) is only valid once that
        one exists."""
        checked, failed = [], 0
        for number, entry in enumerate(documents, start=1):
            result = self.execute(
                {"doctype": entry["doctype"], "data": dict(entry["data"]), "validate_only": True}
            )
            row = {
                "document": number,
                "doctype": entry["doctype"],
                "validation_passed": bool(result.get("success")),
            }
            if not result.get("success"):
                failed += 1
                row["error"] = result.get("error")
            checked.append(row)
        return {
            "success": not failed,
            "validation_passed": not failed,
            "documents": checked,
            "message": _("{0} of {1} documents pass validation. Nothing was created.").format(
                len(documents) - failed, len(documents)
            ),
        }


# Make sure class name matches file name for discovery
document_create = DocumentCreate
