/**
 * A Docs, Sheets or Slides batchUpdate's requests, each said in words: "Insert text “Q4 notes”",
 * "Rename a sheet to “Totals”", "Add a text box “FAC live run”". Each request is an object with one
 * key, its type, as the Google MCP tool definitions (update_doc, update_spreadsheet,
 * update_presentation) document them. A type this table doesn't know reads as its own name in words.
 *
 * Part of ApprovalPreview's lazy chunk, so its table stays out of the chat's first screen.
 */
import { __ } from "@/utils/i18n";
import { fieldLabel } from "@/utils/toolLabel";
import { quote } from "./presenters/shared";

const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const span = (range) => Math.max(1, Number(range?.endIndex) - Number(range?.startIndex) || 1);
const rows = (list) => (Array.isArray(list) ? list.length : 0);

const named = (text, withName, without) => (text ? withName(quote(text)) : without());
const replace = (find, replacement) => __("Replace “{0}” with “{1}”", [quote(find, 40), quote(replacement, 40)]);

function dimension(range, add) {
	const count = span(range);
	const columns = range?.dimension === "COLUMNS";
	if (add) return columns ? __("Insert {0} columns", [count]) : __("Insert {0} rows", [count]);
	return columns ? __("Delete {0} columns", [count]) : __("Delete {0} rows", [count]);
}

function renamed(body, ofWhat, otherwise) {
	const title = body.properties?.title;
	const fields = String(body.fields ?? "");
	return title && (fields === "*" || fields.split(",").includes("title")) ? ofWhat(quote(title)) : otherwise();
}

const DESCRIBE = {
	// Docs and Slides
	insertText: (body) => __("Insert text “{0}”", [quote(body.text)]),
	replaceAllText: (body) => replace(body.containsText?.text, body.replaceText),
	deleteContentRange: () => __("Delete part of the text"),
	deleteText: () => __("Delete text"),
	updateTextStyle: () => __("Change the text style"),
	updateParagraphStyle: () => __("Change the paragraph style"),
	createParagraphBullets: () => __("Add bullets"),
	deleteParagraphBullets: () => __("Remove bullets"),
	insertTable: (body) => __("Insert a table of {0} × {1}", [body.rows, body.columns]),
	createTable: (body) => __("Insert a table of {0} × {1}", [body.rows, body.columns]),
	insertInlineImage: () => __("Insert an image"),
	createImage: () => __("Insert an image"),
	insertPageBreak: () => __("Insert a page break"),
	deletePositionedObject: () => __("Delete an image or drawing"),
	createNamedRange: (body) => named(body.name, (name) => __("Name a range “{0}”", [name]), () => __("Name a range")),
	// Slides
	createSlide: () => __("Add a slide"),
	createShape: (body) => (body.shapeType === "TEXT_BOX" ? __("Add a text box") : __("Add a shape")),
	createLine: () => __("Add a line"),
	createVideo: () => __("Add a video"),
	createSheetsChart: () => __("Add a chart from Sheets"),
	deleteObject: () => __("Delete a slide or an element on it"),
	duplicateObject: () => __("Duplicate a slide or an element on it"),
	updateSlidesPosition: () => __("Move slides"),
	updatePageElementTransform: () => __("Move or resize an element"),
	updateShapeProperties: () => __("Change a shape's look"),
	updatePageProperties: () => __("Change a slide's background"),
	// Sheets
	updateSpreadsheetProperties: (body) =>
		renamed(body, (title) => __("Rename the spreadsheet to “{0}”", [title]), () => __("Change the spreadsheet's settings")),
	updateSheetProperties: (body) => renamed(body, (title) => __("Rename a sheet to “{0}”", [title]), () => __("Change a sheet's settings")),
	addSheet: (body) => named(body.properties?.title, (title) => __("Add a sheet “{0}”", [title]), () => __("Add a sheet")),
	deleteSheet: () => __("Delete a sheet"),
	duplicateSheet: (body) => named(body.newSheetName, (title) => __("Copy a sheet as “{0}”", [title]), () => __("Copy a sheet")),
	findReplace: (body) => replace(body.find, body.replacement),
	updateCells: (body) => __("Write {0} rows of cells", [rows(body.rows)]),
	appendCells: (body) => __("Add {0} rows at the end of a sheet", [rows(body.rows)]),
	repeatCell: () => __("Fill or format a range of cells"),
	insertDimension: (body) => dimension(body.range, true),
	deleteDimension: (body) => dimension(body.range, false),
	deleteRange: () => __("Delete a range of cells"),
	mergeCells: () => __("Merge cells"),
	sortRange: () => __("Sort a range"),
	addChart: () => __("Add a chart"),
	setBasicFilter: () => __("Set a filter"),
	addConditionalFormatRule: () => __("Add a conditional format"),
	autoResizeDimensions: () => __("Resize columns to fit"),
	updateBorders: () => __("Change borders"),
};

function describe(type, body) {
	if (!Object.hasOwn(DESCRIBE, type)) return fieldLabel(type);
	return DESCRIBE[type](isObject(body) ? body : {});
}

/** Each request as a line. A Slides text box and the text then put in it read as one line. */
export function describeRequests(requests) {
	const list = (Array.isArray(requests) ? requests : []).filter(isObject);
	const lines = [];
	for (let i = 0; i < list.length; i++) {
		const [type, body] = Object.entries(list[i])[0] ?? [];
		if (!type) continue;
		const next = list[i + 1]?.insertText;
		const boxText = type === "createShape" && body?.shapeType === "TEXT_BOX" && next && next.objectId === body.objectId;
		if (boxText && next.text) {
			lines.push(__("Add a text box “{0}”", [quote(next.text)]));
			i += 1;
		} else lines.push(describe(type, body));
	}
	return lines;
}
