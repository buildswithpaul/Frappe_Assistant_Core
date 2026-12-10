# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Page manifest helpers: validation, denylist, widening and plain-language summaries.

Pure: no database access.
"""

from frappe import _

# Mirrors DENIED_DOCTYPES in chat/frontend/src/utils/pageManifest.js (the bridge side).
DENIED_DOCTYPES: frozenset[str] = frozenset(
    {
        "User",
        "Role",
        "Has Role",
        "DocPerm",
        "Custom DocPerm",
        "User Permission",
        "Server Script",
        "Client Script",
        "Webhook",
        "Notification",
        "Communication",
        "Email Account",
        "Custom Field",
        "Property Setter",
        "FAC Page",
        "FAC Skill",
        "Prompt Template",
        "FAC Marketplace Repo",
    }
)
# Mirrors DENIED_PREFIXES in pageManifest.js: every doctype of this app and its runtime companions.
DENIED_PREFIXES: tuple[str, ...] = ("FAC ", "Assistant ", "Prompt ")

_DENIED_FOLDED = frozenset(name.casefold() for name in DENIED_DOCTYPES)
_PREFIXES_FOLDED = tuple(prefix.casefold() for prefix in DENIED_PREFIXES)

_WRITE_VERBS = {
    "set_value": "Changes {0}",
    "insert": "Creates {0}",
    "delete": "Deletes {0}",
    "submit": "Submits {0}",
    "cancel": "Cancels {0}",
}


def validation_error(manifest) -> str | None:
    """Return why `manifest` is not {reads, writes, requires}, or None when it is well formed."""
    if not isinstance(manifest, dict):
        return _("The manifest must be an object.")
    reads = manifest.get("reads")
    if not isinstance(reads, list) or not all(isinstance(item, str) for item in reads):
        return _("The manifest reads must be a list of names.")
    writes = manifest.get("writes")
    if not isinstance(writes, list):
        return _("The manifest writes must be a list.")
    for rule in writes:
        if not (
            isinstance(rule, dict)
            and isinstance(rule.get("method"), str)
            and isinstance(rule.get("doctype"), str)
            and isinstance(rule.get("fields"), list)
            and all(isinstance(field, str) for field in rule["fields"])
        ):
            return _("Each manifest write needs a method, a doctype and a list of fields.")
    if not isinstance(manifest.get("requires"), dict):
        return _("The manifest requires must be an object.")
    return None


def is_denied(doctype: str) -> bool:
    """Whether no page may read or write `doctype`, whatever its manifest declares.

    Frappe finds a doctype whatever its case, so "user" or " User" is User.
    """
    if not isinstance(doctype, str):
        return True
    name = doctype.strip().casefold()
    return name in _DENIED_FOLDED or name.startswith(_PREFIXES_FOLDED)


def denied_in(manifest: dict) -> list[str]:
    """Doctypes named in reads or writes that the platform denylist forbids."""
    named = list(manifest.get("reads") or [])
    named += [rule.get("doctype") for rule in manifest.get("writes") or []]
    denied: list[str] = []
    for name in named:
        if isinstance(name, str) and is_denied(name) and name not in denied:
            denied.append(name)
    return denied


def _write_scopes(manifest: dict) -> dict[tuple[str, str], set[str]]:
    scopes: dict[tuple[str, str], set[str]] = {}
    for rule in manifest.get("writes") or []:
        scopes.setdefault((rule["method"], rule["doctype"]), set()).update(rule["fields"])
    return scopes


def widens(old: dict | None, new: dict) -> bool:
    """True when `new` grants any read, (method, doctype) or field that `old` lacks."""
    if old is None:
        return True
    if set(new.get("reads") or []) - set(old.get("reads") or []):
        return True
    old_scopes = _write_scopes(old)
    for key, fields in _write_scopes(new).items():
        if key not in old_scopes or fields - old_scopes[key]:
            return True
    return False


def describe(manifest: dict) -> list[str]:
    """Plain sentences for the permissions a page asks for."""
    lines = [_("Reads {0}").format(name) for name in manifest.get("reads") or []]
    for rule in manifest.get("writes") or []:
        verb = _WRITE_VERBS.get(rule["method"])
        sentence = (
            _(verb).format(rule["doctype"])
            if verb
            else _("Runs {0} on {1}").format(rule["method"], rule["doctype"])
        )
        if rule["fields"]:
            sentence = f"{sentence}: {', '.join(rule['fields'])}"
        lines.append(sentence)
    return lines
