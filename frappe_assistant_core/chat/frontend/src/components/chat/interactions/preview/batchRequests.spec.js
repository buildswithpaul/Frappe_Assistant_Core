// Request shapes from the Google MCP tool definitions (update_doc, update_spreadsheet,
// update_presentation), which document each batchUpdate request type and its fields.
import { describe, expect, it } from "vitest";

import { describeRequests } from "./batchRequests";

describe("describeRequests", () => {
	it("says each request in words, quoting the user's text on one line", () => {
		const long = "A".repeat(80);
		expect(
			describeRequests([
				{ insertText: { location: { index: 1 }, text: `Line one\nline two ${long}` } },
				{ updateSpreadsheetProperties: { properties: { title: "Q4 budget" }, fields: "title" } },
				{ updateSheetProperties: { properties: { sheetId: 0, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
				{ insertDimension: { range: { sheetId: 0, dimension: "COLUMNS", startIndex: 2, endIndex: 4 } } },
				{ insertTable: { rows: 3, columns: 2, endOfSegmentLocation: {} } },
			]),
		).toEqual([
			// Cut in the sentence, and given whole beside it.
			{ text: `Insert text “Line one line two ${"A".repeat(41)}…”`, full: [`Line one\nline two ${long}`] },
			// A Sheets request's fields its sentence doesn't say are listed beside it.
			{ text: "Rename the spreadsheet to “Q4 budget”", full: ['Properties: {"title":"Q4 budget"}', "Fields: title"] },
			{
				text: "Change a sheet's settings",
				full: ['Properties: {"sheetId":0,"gridProperties":{"frozenRowCount":1}}', "Fields: gridProperties.frozenRowCount"],
			},
			{ text: "Insert 2 columns", full: ['Range: {"sheetId":0,"dimension":"COLUMNS","startIndex":2,"endIndex":4}'] },
			{ text: "Insert a table of 3 × 2", full: [] },
		]);
	});

	it("names a request type it doesn't know by its own name, and skips what isn't a request", () => {
		expect(describeRequests([{ updateEmbeddedObjectBorder: { objectId: 1 } }, null, "x", {}])).toEqual([
			{ text: "Update embedded object border (open “Show all fields” to see what it sets)", full: [] },
		]);
	});

	it("keeps a text box and its text apart when the text goes into another shape", () => {
		expect(
			describeRequests([
				{ createShape: { objectId: "box", shapeType: "TEXT_BOX", elementProperties: { pageObjectId: "p" } } },
				{ insertText: { objectId: "title", text: "Hello" } },
			]),
		).toEqual([
			{ text: "Add a text box", full: [] },
			{ text: "Insert text “Hello”", full: [] },
		]);
	});
});
