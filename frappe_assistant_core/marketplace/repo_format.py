# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""Parser for the v1 marketplace repo format. Pure: no database access.

Takes the repo as {repo-relative POSIX path: bytes} and returns plain dataclasses.
"""

import json
from dataclasses import dataclass, field
from posixpath import basename, splitext

import yaml
from frappe import _

from frappe_assistant_core.marketplace.manifest import validation_error

FORMAT_VERSION = 1
ROOT_FILE = "fac-marketplace.json"
BLOCKLIST_FILE = "blocklist.json"
KNOWN_ITEM_FOLDERS = ("skills", "prompts", "pages")
# A page's screenshots, in the order they are shown; the first is the pack's thumbnail.
PREVIEW_FILES = ("preview.png", "preview-2.png", "preview-3.png")
SKILL_FRONT_MATTER_KEYS = ("title", "description", "category", "skill_type", "linked_tool", "requires_app")
PROMPT_TEXT_KEYS = ("title", "description", "template_content", "rendering_engine")
# The DocType defaults Desk would fill in. Applied at parse time so the catalogue, its hashes and
# the installed records agree, and a record is one Desk could have produced.
SKILL_DEFAULTS = {"skill_type": "Tool Usage"}
PROMPT_DEFAULTS = {"rendering_engine": "Jinja2"}
ARGUMENT_DEFAULTS = {"argument_type": "string", "is_required": 0}


class RepoFormatError(Exception):
    pass


@dataclass
class SkillSpec:
    skill_id: str
    fields: dict
    # Repo-relative path of the item's file, for linking to its source.
    source_path: str | None = None


@dataclass
class PromptSpec:
    prompt_id: str
    fields: dict
    source_path: str | None = None


@dataclass
class PageSpec:
    slug: str
    title: str
    description: str | None
    suggested_roles: list[str]
    manifest: dict
    html: str
    script: str
    style: str
    # Repo-relative paths of the page's screenshots, so a client loads them from the host at the commit.
    preview_paths: list[str] = field(default_factory=list)
    source_path: str | None = None


@dataclass
class BlockEntry:
    repo_url: str
    pack_id: str
    commit: str | None
    content_hash: str | None
    reason: str | None


@dataclass
class PackSpec:
    folder: str
    id: str
    title: str
    description: str | None
    version: str
    author: str | None
    homepage: str | None
    icon: str | None
    min_fac_version: str | None
    requires: dict
    # One label from the marketplace's single list (Manufacturing, HR & Payroll, ...), for browsing.
    category: str | None = None
    skills: list[SkillSpec] = field(default_factory=list)
    prompts: list[PromptSpec] = field(default_factory=list)
    pages: list[PageSpec] = field(default_factory=list)
    # Why the pack cannot be installed although it is listed.
    problems: list[str] = field(default_factory=list)


@dataclass
class RepoContents:
    name: str
    description: str | None
    packs: list[PackSpec]
    blocklist: list[BlockEntry]
    notices: list[str]


def _load_json(files: dict[str, bytes], path: str):
    if path not in files:
        raise RepoFormatError(_("Missing file {0}").format(path))
    try:
        return json.loads(files[path].decode("utf-8"))
    except (UnicodeDecodeError, ValueError) as exc:
        raise RepoFormatError(_("{0} is not valid JSON").format(path)) from exc


def _text(files: dict[str, bytes], path: str) -> str:
    try:
        return files.get(path, b"").decode("utf-8")
    except UnicodeDecodeError as exc:
        raise RepoFormatError(_("{0} is not valid UTF-8").format(path)) from exc


def _object(value, path: str) -> dict:
    if not isinstance(value, dict):
        raise RepoFormatError(_("{0} must contain a JSON object").format(path))
    return value


def _parse_blocklist(files: dict[str, bytes]) -> list[BlockEntry]:
    if BLOCKLIST_FILE not in files:
        return []
    entries = _object(_load_json(files, BLOCKLIST_FILE), BLOCKLIST_FILE).get("entries", [])
    if not isinstance(entries, list):
        raise RepoFormatError(_("{0} entries must be a list").format(BLOCKLIST_FILE))
    blocked = []
    for entry in entries:
        entry = _object(entry, BLOCKLIST_FILE)
        if not entry.get("repo_url") or not entry.get("pack_id"):
            raise RepoFormatError(_("Each {0} entry needs repo_url and pack_id").format(BLOCKLIST_FILE))
        blocked.append(
            BlockEntry(
                repo_url=entry["repo_url"],
                pack_id=entry["pack_id"],
                commit=entry.get("commit"),
                content_hash=entry.get("content_hash"),
                reason=entry.get("reason"),
            )
        )
    return blocked


def _with_defaults(values: dict, defaults: dict) -> dict:
    return {**values, **{key: value for key, value in defaults.items() if not values.get(key)}}


def _require_strings(values: dict, keys, path: str) -> None:
    for key in keys:
        if values.get(key) is not None and not isinstance(values[key], str):
            raise RepoFormatError(_("{0}: {1} must be text").format(path, key))


def _parse_skill(files: dict[str, bytes], path: str) -> SkillSpec:
    text = _text(files, path)
    parts = text.split("---", 2)
    if not text.startswith("---") or len(parts) < 3:
        raise RepoFormatError(_("{0} needs YAML front matter").format(path))
    try:
        meta = yaml.safe_load(parts[1]) or {}
    except yaml.YAMLError as exc:
        raise RepoFormatError(_("{0} has invalid front matter").format(path)) from exc
    meta = _object(meta, path)
    _require_strings(meta, ("skill_id", *SKILL_FRONT_MATTER_KEYS), path)
    skill_id = meta.get("skill_id") or splitext(basename(path))[0]
    fields = {key: meta.get(key) for key in SKILL_FRONT_MATTER_KEYS}
    fields["content"] = parts[2].strip("\n")
    return SkillSpec(skill_id=skill_id, fields=_with_defaults(fields, SKILL_DEFAULTS), source_path=path)


def _parse_prompt(files: dict[str, bytes], path: str) -> PromptSpec:
    fields = _object(_load_json(files, path), path)
    _require_strings(fields, ("prompt_id", *PROMPT_TEXT_KEYS), path)
    arguments = fields.get("arguments")
    if arguments is not None:
        if not isinstance(arguments, list) or not all(isinstance(row, dict) for row in arguments):
            raise RepoFormatError(_("{0}: arguments must be a list of objects").format(path))
        for row in arguments:
            _require_strings(row, ("argument_name", "argument_type", "description", "allowed_values"), path)
        fields["arguments"] = [_with_defaults(row, ARGUMENT_DEFAULTS) for row in arguments]
    prompt_id = fields.pop("prompt_id", None) or splitext(basename(path))[0]
    return PromptSpec(prompt_id=prompt_id, fields=_with_defaults(fields, PROMPT_DEFAULTS), source_path=path)


def _parse_page(files: dict[str, bytes], folder: str, problems: list[str]) -> PageSpec:
    path = f"{folder}/page.json"
    page = _object(_load_json(files, path), path)
    _require_strings(page, ("slug", "title", "description"), path)
    roles = page.get("suggested_roles") or []
    if not isinstance(roles, list) or not all(isinstance(role, str) for role in roles):
        raise RepoFormatError(_("{0}: suggested_roles must be a list of names").format(path))
    manifest = page.get("manifest")
    problem = validation_error(manifest)
    if problem:
        problems.append(f"{path}: {problem}")
        manifest = {"reads": [], "writes": [], "requires": {}}
    return PageSpec(
        slug=page.get("slug") or basename(folder),
        title=page.get("title") or basename(folder),
        description=page.get("description"),
        suggested_roles=list(roles),
        manifest=manifest,
        html=_text(files, f"{folder}/index.html"),
        script=_text(files, f"{folder}/script.js"),
        style=_text(files, f"{folder}/style.css"),
        preview_paths=[f"{folder}/{name}" for name in PREVIEW_FILES if f"{folder}/{name}" in files],
        source_path=folder,
    )


def _children(files: dict[str, bytes], prefix: str) -> list[str]:
    """Immediate sub-entries (files or folders) under `prefix/`, sorted."""
    start = len(prefix) + 1
    return sorted({path[start:].split("/", 1)[0] for path in files if path.startswith(prefix + "/")})


def _pack_meta(files: dict[str, bytes], folder: str) -> dict:
    pack_path = f"packs/{folder}/pack.json"
    if pack_path not in files:
        raise RepoFormatError(_("Pack folder {0} has no pack.json").format(folder))
    meta = _object(_load_json(files, pack_path), pack_path)
    _require_strings(
        meta, ("id", "title", "description", "author", "homepage", "icon", "category"), pack_path
    )
    for key in ("id", "title", "version"):
        if not meta.get(key):
            raise RepoFormatError(_("{0} is missing {1}").format(pack_path, key))
    if not isinstance(meta["version"], str | int | float) or isinstance(meta["version"], bool):
        raise RepoFormatError(_("{0}: version must be text").format(pack_path))
    if not isinstance(meta.get("requires") or {}, dict):
        raise RepoFormatError(_("{0}: requires must be an object").format(pack_path))
    return meta


def _unreadable_pack(files: dict[str, bytes], folder: str, problem: str) -> PackSpec:
    """A listed pack whose pack.json cannot be read: listed with the problem, never installable.

    It keeps its declared id when that is text, so a block list entry or an installed copy still
    finds it; otherwise the folder name stands in.
    """
    try:
        declared = json.loads(files[f"packs/{folder}/pack.json"].decode("utf-8")).get("id")
    except (KeyError, UnicodeDecodeError, ValueError, AttributeError):
        declared = None
    return PackSpec(
        folder=folder,
        id=declared if isinstance(declared, str) and declared else folder,
        title=folder,
        description=None,
        version="",
        author=None,
        homepage=None,
        icon=None,
        min_fac_version=None,
        requires={},
        problems=[problem],
    )


def _parse_items(files: dict[str, bytes], base: str, suffix: str, parse, problems: list[str]) -> list:
    """Parse each item file; a malformed one becomes a pack problem instead of failing the repo."""
    items = []
    for name in _children(files, base):
        if not name.endswith(suffix):
            continue
        try:
            items.append(parse(files, f"{base}/{name}"))
        except RepoFormatError as exc:
            problems.append(str(exc))
    return items


def _parse_pack(files: dict[str, bytes], folder: str, notices: list[str]) -> PackSpec:
    """One listed pack. A malformed file in it is one of its problems, so the rest of the repo and
    its block list still sync."""
    root = f"packs/{folder}"
    try:
        meta = _pack_meta(files, folder)
    except RepoFormatError as exc:
        return _unreadable_pack(files, folder, str(exc))

    pack = PackSpec(
        folder=folder,
        id=meta["id"],
        title=meta["title"],
        description=meta.get("description"),
        version=str(meta["version"]),
        author=meta.get("author"),
        homepage=meta.get("homepage"),
        icon=meta.get("icon"),
        min_fac_version=meta.get("min_fac_version"),
        requires=meta.get("requires") or {},
        category=meta.get("category"),
    )
    for child in _children(files, root):
        if child == "pack.json":
            continue
        base = f"{root}/{child}"
        if child == "skills":
            pack.skills = _parse_items(files, base, ".md", _parse_skill, pack.problems)
        elif child == "prompts":
            pack.prompts = _parse_items(files, base, ".json", _parse_prompt, pack.problems)
        elif child == "pages":
            for name in _children(files, base):
                if f"{base}/{name}/page.json" not in files:
                    notices.append(_("Pack {0}: ignored {1} in pages").format(folder, name))
                    continue
                try:
                    page = _parse_page(files, f"{base}/{name}", pack.problems)
                except RepoFormatError as exc:
                    pack.problems.append(str(exc))
                    continue
                pack.pages.append(page)
                if not page.preview_paths:
                    notices.append(
                        _(
                            "Pack {0}: page {1} has no preview.png, so admins cannot see it before installing."
                        ).format(folder, name)
                    )
        else:
            notices.append(_("Pack {0}: ignored unknown folder {1}").format(folder, child))
    return pack


def parse_repo(files: dict[str, bytes]) -> RepoContents:
    root = _object(_load_json(files, ROOT_FILE), ROOT_FILE)
    if root.get("format") != FORMAT_VERSION:
        raise RepoFormatError(_("Unsupported repo format {0}").format(root.get("format")))
    folders = root.get("packs") or []
    if not isinstance(folders, list):
        raise RepoFormatError(_("{0} packs must be a list").format(ROOT_FILE))

    notices: list[str] = []
    return RepoContents(
        name=root.get("name") or "",
        description=root.get("description"),
        packs=[_parse_pack(files, folder, notices) for folder in folders],
        blocklist=_parse_blocklist(files),
        notices=notices,
    )
