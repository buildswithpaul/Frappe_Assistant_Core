# Frappe Assistant Core - AI Assistant integration for Frappe Framework
# Copyright (C) 2025 Paul Clinton
# AGPL-3.0 License

"""FAC's skills in Flow (#35742). Flow syncs every app's skills/<name>/SKILL.md into locked
Flow Skills and lists each on its Assistant. FAC writes its skills once, in docs/skills;
`write_skills()` renders the workflows that work in Flow into skills/, with a note that maps
FAC's tool names to Flow's. The migration tools' pages go inside migrate-data, as files it
loads when needed, so they don't fill every Assistant prompt. A test fails when the two differ.

Regenerate after editing one of these skills:
    ./env/bin/python -m frappe_assistant_core.flow.skills
"""

import json
import shutil
from pathlib import Path

APP = "frappe_assistant_core"
REPO = Path(__file__).resolve().parents[2]
MANIFEST = REPO / APP / "data" / "system_skills.json"
SOURCES = REPO / "docs" / "skills"
SKILLS = REPO / "skills"

# The setup and migration workflows, each a Flow Skill.
FLOW_SKILLS = (
    "migrate-data",
    "migration-sign-off",
    "site-health-check",
    "setup-change-protocol",
    "guided-setup",
    "add-custom-field",
    "set-up-approval-workflow",
    "configure-naming-series",
)
# The tool pages migrate-data sends the model to: files in its folder.
MIGRATION_PAGES = (
    "start-import-session-usage",
    "get-import-schema-usage",
    "set-column-mapping-usage",
    "dry-run-import-usage",
    "start-import-usage",
    "set-opening-stock-usage",
    "import-opening-stock-usage",
    "set-opening-invoices-usage",
    "import-opening-invoices-usage",
    "set-opening-balances-usage",
    "import-opening-balances-usage",
    "import-chart-of-accounts-usage",
    "plan-migration-usage",
    "run-migration-plan-usage",
    "extract-file-content-usage",
)
PAGES_FOLDER = "tools"

IN_FLOW = f"""> **In Flow.** This comes from Frappe Assistant Core (FAC) and names FAC's tools. Where you have
> them, use Flow's own: `list_documents` and `get_document` are `read_records`; `create_document` is
> `create`; `update_document` is `update`; `delete_document` is `delete`; `get_doctype_info` is
> `describe`; `generate_report` is `run_report`; `document_action` and `run_workflow` are
> `run_action`; `run_python_code` and `run_database_query` are `execute`. FAC's import tools are
> `{APP}__<name>`; without them, hand the work to the `{APP}/FAC` agent with `subagent`,
> and continue it by its `subagent_id`; if you can't, tell the user to open a chat with that agent.
> `get_skill("<name>-usage")` is `load_skill("{APP}/migrate-data", file="{PAGES_FOLDER}/<name>-usage.md")`,
> any other `get_skill("<name>")` is `load_skill("{APP}/<name>")`; skip one this site doesn't have.
> Without `generate_document`, give links instead of a PDF. Where it says `ask_user` or an approval
> card, ask in plain text and wait, or rely on Flow's own approval."""


def manifest() -> dict[str, dict]:
    """FAC's system skills by id."""
    return {entry["skill_id"]: entry for entry in json.loads(MANIFEST.read_text(encoding="utf-8"))}


def instructions(entry: dict) -> str:
    """One skill's text as Flow gets it: the note on tool names, then the skill."""
    body = (SOURCES / entry["content_file"]).read_text(encoding="utf-8").strip()
    return f"{IN_FLOW}\n\n{body}"


def render(entry: dict) -> str:
    """The SKILL.md Flow reads for one manifest entry."""
    # JSON strings are valid YAML, so any description survives the frontmatter as written.
    description = json.dumps(entry["description"], ensure_ascii=False)
    return f"---\nname: {entry['skill_id']}\ndescription: {description}\n---\n\n{instructions(entry)}\n"


def rendered() -> dict[str, str]:
    """Every file of FAC's Flow skills by its path in skills/, from the manifest and docs/skills."""
    entries = manifest()
    files = {f"{name}/SKILL.md": render(entries[name]) for name in FLOW_SKILLS}
    for name in MIGRATION_PAGES:
        files[f"migrate-data/{PAGES_FOLDER}/{name}.md"] = instructions(entries[name]) + "\n"
    return files


def write_skills() -> None:
    """Rewrite skills/ from the sources."""
    shutil.rmtree(SKILLS, ignore_errors=True)
    for path, text in rendered().items():
        (SKILLS / path).parent.mkdir(parents=True, exist_ok=True)
        (SKILLS / path).write_text(text, encoding="utf-8")


if __name__ == "__main__":
    write_skills()
