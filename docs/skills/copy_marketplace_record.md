# How to Use copy_marketplace_record

## Overview

The `copy_marketplace_record` tool makes an editable copy of a FAC Page, FAC Skill or Prompt Template that a marketplace pack installed. Those records have `marketplace_pack` set and are read-only: `update_document` on their content fails with "…comes from the marketplace pack … and can't be edited". The copy is how a user changes one.

When the user asks you to change such a record, copy it with this tool, then make the change on the copy with `update_document`. Don't try `update_document` on the original first.

## Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `doctype` | string | Yes | `FAC Page`, `FAC Skill` or `Prompt Template` |
| `name` | string | Yes | The marketplace record's name |

## Reading the result

- `name`: the copy's record name. Edit this one.
- `copied_from`: the original's name.
- `page_url`: for a page, where the copy opens.

## What the copy is

- A page copy is personal ("Only me") and unpublished, with `origin` "Local" and a slug ending in `-copy`. Sharing or publishing it follows the usual page rules: only a System Manager can.
- A skill or prompt copy is a private draft, with an id ending in `-copy`.
- Pack updates never change the copy, and the original stays installed beside it. The copy's `copied_from` names the original. When a later pack update changes the original, the copy's Desk form says so with a link to the pack's changes, and its card in the Pages view shows "Original updated". If the user asks what changed, compare the copy with the original using `get_document`; never edit the original. Tell the user the original is still there, so they can ask an admin to hide or uninstall it if the copy replaces it.

## Who can copy

- A page: only someone who can edit the original, because its script comes with the copy. In practice, a System Manager.
- A skill or prompt template: anyone who can read it.

A record that is not from a pack is refused: edit it directly instead.
