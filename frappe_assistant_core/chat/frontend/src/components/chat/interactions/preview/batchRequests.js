/**
 * A Docs, Sheets or Slides batchUpdate's requests, each said in words: "Insert text “Q4 notes”",
 * "Rename a sheet to “Totals”", "Add a text box “FAC live run”". Each request is an object with one
 * key, its type, as the Google MCP tool definitions (update_doc, update_spreadsheet,
 * update_presentation) document them. A type this table doesn't know reads as its own name in words.
 *
 * A sentence quotes the user's text short; any text it cut is also given whole (`full`), any
 * link a request sets is named by its whole address, and the value of every cell a Sheets request
 * writes is given too (a formula said as a formula, its addresses as links), so nothing the batch
 * writes is hidden.
 *
 * Part of ApprovalPreview's lazy chunk, so its table stays out of the chat's first screen.
 */
import { __ } from "@/utils/i18n";
import { fieldLabel } from "@/utils/toolLabel";
import { groupRequests, hasText, isObject, quote } from "./presenters/shared";

const span = (range) => Math.max(1, Number(range?.endIndex) - Number(range?.startIndex) || 1);
const rows = (list) => (Array.isArray(list) ? list.length : 0);

// A request's quotes, short in the sentence; what one cuts goes to `cut`, to be shown whole.
function quoter(cut) {
	return (text, max = 60) => {
		const short = quote(text, max);
		const whole = String(text ?? "");
		if (short !== whole.replace(/\s+/g, " ").trim()) cut.push(whole);
		return short;
	};
}

// Every link address a request sets, at any depth: Docs' textStyle.link.url, Slides' style.link.url,
// Sheets' textFormat.link.uri.
function linksIn(value, found = new Set(), depth = 0) {
	if (depth > 8 || value === null || typeof value !== "object") return found;
	if (isObject(value.link)) [value.link.url, value.link.uri].filter(hasText).forEach((url) => found.add(url));
	Object.values(value).forEach((child) => linksIn(child, found, depth + 1));
	return found;
}

const URL_IN_FORMULA = /https?:\/\/[^\s"')]+/g;
// A request writes cells only through these, each giving the cells it carries.
const rowCells = (body) => (Array.isArray(body.rows) ? body.rows.flatMap((row) => row?.values ?? []) : []);
const CELLS = { updateCells: rowCells, appendCells: rowCells, repeatCell: (body) => [body.cell] };
// The most cell values listed in full before a count of the rest.
const MAX_CELLS = 20;

// What a cell is given as: a formula says it is one, since it runs when the sheet opens.
function cellText(cell) {
	const value = isObject(cell) ? cell.userEnteredValue : null;
	if (!isObject(value)) return null;
	if (hasText(value.formulaValue)) return __("Formula: {0}", [value.formulaValue]);
	const plain = [value.stringValue, value.numberValue, value.boolValue].find((v) => v !== undefined && v !== null && v !== "");
	return plain === undefined ? null : String(plain);
}

// Every cell value a request writes, whole, capped with a count; its formulas' web addresses.
function cellsOf(type, body) {
	const cells = Object.hasOwn(CELLS, type) ? CELLS[type](body) : [];
	const texts = cells.map(cellText).filter((text) => text !== null);
	const full = texts.slice(0, MAX_CELLS);
	if (texts.length > MAX_CELLS) full.push(__("… and {0} more cells", [texts.length - MAX_CELLS]));
	const urls = cells.flatMap((cell) => String(cell?.userEnteredValue?.formulaValue ?? "").match(URL_IN_FORMULA) ?? []);
	return { full, urls };
}

const named = (text, withName, without) => (hasText(text) ? withName(text) : without());
const replace = (q, find, replacement) => __("Replace “{0}” with “{1}”", [q(find, 40), q(replacement, 40)]);

function dimension(range, add) {
	const count = span(range);
	const columns = range?.dimension === "COLUMNS";
	if (add) return columns ? __("Insert {0} columns", [count]) : __("Insert {0} rows", [count]);
	return columns ? __("Delete {0} columns", [count]) : __("Delete {0} rows", [count]);
}

function renamed(body, ofWhat, otherwise) {
	const title = body.properties?.title;
	const fields = String(body.fields ?? "");
	return hasText(title) && (fields === "*" || fields.split(",").includes("title")) ? ofWhat(title) : otherwise();
}

const DESCRIBE = {
	// Docs and Slides
	insertText: (body, q) => __("Insert text “{0}”", [q(body.text)]),
	replaceAllText: (body, q) => replace(q, body.containsText?.text, body.replaceText),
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
	createNamedRange: (body, q) => named(body.name, (name) => __("Name a range “{0}”", [q(name)]), () => __("Name a range")),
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
	updateSpreadsheetProperties: (body, q) =>
		renamed(body, (title) => __("Rename the spreadsheet to “{0}”", [q(title)]), () => __("Change the spreadsheet's settings")),
	updateSheetProperties: (body, q) =>
		renamed(body, (title) => __("Rename a sheet to “{0}”", [q(title)]), () => __("Change a sheet's settings")),
	addSheet: (body, q) => named(body.properties?.title, (title) => __("Add a sheet “{0}”", [q(title)]), () => __("Add a sheet")),
	deleteSheet: () => __("Delete a sheet"),
	duplicateSheet: (body, q) => named(body.newSheetName, (title) => __("Copy a sheet as “{0}”", [q(title)]), () => __("Copy a sheet")),
	findReplace: (body, q) => replace(q, body.find, body.replacement),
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

/** Each change as `{text, full}`: its sentence, and the user's text it quoted short, whole. */
export function describeRequests(requests) {
	return groupRequests(requests).map(({ type, body, boxText }) => {
		const full = [];
		const q = quoter(full);
		let text;
		if (boxText !== null) text = __("Add a text box “{0}”", [q(boxText)]);
		else text = Object.hasOwn(DESCRIBE, type) ? DESCRIBE[type](body, q) : fieldLabel(type);
		const cells = cellsOf(type, body);
		full.push(...cells.full);
		const links = [...new Set([...linksIn(body), ...cells.urls])];
		if (links.length) text = __("{0}, linking to {1}", [text, links.join(", ")]);
		return { text, full };
	});
}
