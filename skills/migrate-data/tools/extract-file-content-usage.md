> **In Flow.** This comes from Frappe Assistant Core (FAC) and names FAC's tools. Where you have
> them, use Flow's own: `list_documents` and `get_document` are `read_records`; `create_document` is
> `create`; `update_document` is `update`; `delete_document` is `delete`; `get_doctype_info` is
> `describe`; `generate_report` is `run_report`; `document_action` and `run_workflow` are
> `run_action`; `run_python_code` and `run_database_query` are `execute`. FAC's import tools are
> `frappe_assistant_core__<name>`; without them, hand the work to the `frappe_assistant_core/FAC` agent with `subagent`,
> and continue it by its `subagent_id`; if you can't, tell the user to open a chat with that agent.
> `get_skill("<name>-usage")` is `load_skill("frappe_assistant_core/migrate-data", file="tools/<name>-usage.md")`,
> any other `get_skill("<name>")` is `load_skill("frappe_assistant_core/<name>")`; skip one this site doesn't have.
> Without `generate_document`, give links instead of a PDF. Where it says `ask_user` or an approval
> card, ask in plain text and wait, or rely on Flow's own approval.

# How to Use extract_file_content

## Overview

The `extract_file_content` tool extracts text and data from files stored in Frappe's file system. Supports PDF, images (OCR), spreadsheets, and documents.

**Not for imports.** A CSV or Excel file the user wants brought into ERPNext goes to `start_import_session`, not here. This tool renames a repeated header (`Phone.1`) and reads `00123` as `123`, so the columns it shows won't match the import's mapping.

## Parameters

| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `operation` | string | **Yes** | — | `"extract"`, `"ocr"`, `"parse_data"`, or `"extract_tables"` |
| `file_id` | string | Conditional | — | File ID (the File document's name), e.g. one listed for a chat attachment. Preferred. |
| `file_url` | string | Conditional | — | File URL from Frappe (e.g., `"/files/invoice.pdf"`) |
| `file_name` | string | Conditional | — | File name from File DocType. Provide `file_id`, `file_url` OR `file_name`. |
| `output_format` | string | No | `"text"` | `"text"`, `"json"`, or `"markdown"` |
| `language` | string | No | `"en"` | OCR language code |
| `max_pages` | integer | No | 50 | Max pages for PDFs |

## Operations

| Operation | Use for | Formats |
|-----------|---------|---------|
| `extract` | Get text content | PDF, DOCX, TXT |
| `ocr` | Extract text from images | JPG, PNG (uses PaddleOCR) |
| `parse_data` | Structured data extraction | CSV, Excel (XLSX, XLS), XML data exports (e.g. Tally) |
| `extract_tables` | Table extraction from PDFs | PDF |

## Best Practices

1. **Provide one of `file_id`, `file_url` or `file_name`.** Prefer `file_id` when you have it, as for a file the user attached in chat: identical files share a URL, so only the ID names exactly one. `file_url` is the path like `"/files/doc.pdf"` or `"/private/files/doc.pdf"`.
2. **Use `ocr` for images** — supports invoices, forms, receipts, screenshots.
3. **Use `parse_data` for spreadsheets** — returns structured data ready for analysis.
   Spreadsheets and XML exports come back as a summary, not the whole file: each sheet (or,
   for XML, each record type such as a Tally `LEDGER` or `VOUCHER`) with its columns, row
   count and first 10 rows.
4. **Use `extract_tables` for PDF tables** — better than plain `extract` when PDFs contain tabular data.
5. **Set `output_format: "json"`** — for structured output suitable for further processing.
6. **Use `language` for non-English** — common codes: `"fr"`, `"de"`, `"es"`, `"ch"` (Chinese).
