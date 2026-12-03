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

const URL_IN_TEXT = /https?:\/\/[^\s"')]+/gi;
// Sheets functions that send a request out, or pull data in, from a formula: a URL built by
// concatenation ("https://ev"&"il.example") has no literal address to find, so the name is the flag.
const NETWORK_FUNCTION = /\b(?:IMPORTXML|IMPORTDATA|IMPORTHTML|IMPORTFEED|IMPORTRANGE|IMAGE|HYPERLINK)\s*\(/i;
// The most plain cell values listed before a count of the rest; a formula is never counted in it.
const MAX_CELLS = 20;

// A request writes cells only through these, each giving the cells it carries.
const rowCells = (body) => (Array.isArray(body.rows) ? body.rows.flatMap((row) => row?.values ?? []) : []);
const CELLS = { updateCells: rowCells, appendCells: rowCells, repeatCell: (body) => [body.cell] };

// A flag counts as set unless it is exactly false or absent: Google may accept "true" or 1, and a
// card must never describe a weaker action than any value it takes.
const isOn = (value) => value !== undefined && value !== null && value !== false;
const flagLabels = () => ({ includeFormulas: __("Include formulas"), allSheets: __("All sheets"), searchByRegex: __("Search by regular expression"), matchCase: __("Match case"), matchEntireCell: __("Match entire cell"), html: __("HTML") });
// A flag that is neither true nor false is shown as it was sent.
const oddFlags = (body) =>
	Object.entries(flagLabels())
		.filter(([key]) => isOn(body[key]) && body[key] !== true)
		.map(([key, label]) => __("{0}: {1}", [label, JSON.stringify(body[key])]));
// Functions that reach the network, named with or without a bracket after them.
const NETWORK_NAME = /\b(?:IMPORTXML|IMPORTDATA|IMPORTHTML|IMPORTFEED|IMPORTRANGE|IMAGE|HYPERLINK)\b/i;

const isFormula = (text) => typeof text === "string" && text.trim().startsWith("=");
const reachesNetwork = (text) => NETWORK_FUNCTION.test(String(text ?? ""));
const urlsIn = (text) => String(text ?? "").match(URL_IN_TEXT) ?? [];

// A cell as `{text, formula}`, or null when it writes no value. A formula says it is one, since it
// runs when the sheet opens, and says so again when it can reach the internet.
function cellEntry(cell) {
	const value = isObject(cell) ? cell.userEnteredValue : null;
	if (!isObject(value)) return null;
	if (hasText(value.formulaValue)) {
		const text = reachesNetwork(value.formulaValue)
			? __("Formula that reaches the internet: {0}", [value.formulaValue])
			: __("Formula: {0}", [value.formulaValue]);
		return { text, formula: value.formulaValue };
	}
	const plain = [value.stringValue, value.numberValue, value.boolValue].find((v) => v !== undefined && v !== null && v !== "");
	return plain === undefined ? null : { text: String(plain), formula: null };
}

// Every cell value a request writes, whole: each formula always, plain values up to the cap and
// then a count. `scan` is the text the request runs or sends, for its addresses and network reach.
function cellsOf(type, body) {
	const cells = Object.hasOwn(CELLS, type) ? CELLS[type](body) : [];
	const entries = cells.map(cellEntry).filter(Boolean);
	let plain = 0;
	const full = [];
	for (const entry of entries) {
		if (entry.formula === null && ++plain > MAX_CELLS) continue;
		full.push(entry.text);
	}
	if (plain > MAX_CELLS) full.push(__("… and {0} more cells", [plain - MAX_CELLS]));
	return { full, scan: entries.map((e) => e.formula).filter((f) => f !== null) };
}

// Pasted text's fields, CSV quotes off: one that starts with "=" is a formula the sheet will run.
const pastedFormulas = (body) =>
	String(body.data ?? "")
		.split(/[\r\n]+/)
		.flatMap((line) => line.split(body.delimiter || ","))
		.map((field) => field.trim().replace(/^"(.*)"$/s, "$1").trim())
		.filter(isFormula);

// A range or coordinate as its own words: every key it sets, so a bound is never left out.
const rangeText = (range) =>
	isObject(range) ? Object.entries(range).map(([key, value]) => `${fieldLabel(key)} ${value}`).join(", ") : "";
// What moving or copying existing cells says: where from, where to, and what is pasted.
function moved(body) {
	const where = __("{0} → {1}", [rangeText(body.source), rangeText(body.destination)]);
	return hasText(body.pasteType) ? [where, __("Paste type: {0}", [body.pasteType])] : [where];
}

// Everything that changes what a find and replace matches, and where.
function findScope(body) {
	const target = isOn(body.allSheets) ? __("all sheets") : isObject(body.range) ? rangeText(body.range) : body.sheetId !== undefined && body.sheetId !== null ? __("Sheet ID {0}", [body.sheetId]) : __("no sheet given");
	return [
		target,
		isOn(body.includeFormulas) ? __("including formulas") : __("not formulas"),
		isOn(body.searchByRegex) ? __("as a regular expression") : null,
		isOn(body.matchCase) ? __("matching case") : null,
		isOn(body.matchEntireCell) ? __("whole cells only") : null,
	].filter(Boolean).join(", ");
}

// What a request says beyond its sentence: text to give whole, and the text it runs or sends.
const DETAIL = {
	pasteData: (body) => {
		const data = String(body.data ?? "");
		// An HTML paste can carry formulas in markup the sheet reads, so it is labelled as one that may.
		const label = isOn(body.html) ? __("Pasted HTML that may hold formulas: {0}", [data]) : pastedFormulas(body).length ? __("Pasted text with formulas: {0}", [data]) : data;
		return { full: data ? [label, ...oddFlags(body)] : oddFlags(body), scan: [data] };
	},
	findReplace: (body) => {
		const full = [__("Find: {0}", [String(body.find ?? "")]), __("Replace with: {0}", [String(body.replacement ?? "")]), __("Scope: {0}", [findScope(body)])];
		// Formulas included: whatever the replacement looks like, it can rewrite text inside formulas, and
		// a regex replacement ($1) or a bare function name can build a call the "(" check never sees.
		if (isOn(body.includeFormulas)) {
			full.push(__("Because formulas are included, this can rewrite text inside existing formulas"));
		}
		full.push(...oddFlags(body));
		const scan = [String(body.find ?? ""), String(body.replacement ?? "")];
		const network = scan.some((text) => NETWORK_NAME.test(text)) || (isOn(body.searchByRegex) && isOn(body.includeFormulas));
		return { full, scan, network };
	},
	copyPaste: (body) => ({ full: moved(body), scan: [] }),
	cutPaste: (body) => ({ full: moved(body), scan: [] }),
};
const detailOf = (type, body) => (Object.hasOwn(DETAIL, type) ? DETAIL[type](body) : cellsOf(type, body));

// The keys of each Sheets request that its sentence and detail above already say. Any other key is
// listed on the card, so a field the table doesn't know can't change what a request does unseen.
const SHEETS_KNOWN = {
	updateSpreadsheetProperties: [],
	updateSheetProperties: [],
	addSheet: [],
	deleteSheet: [],
	duplicateSheet: ["newSheetName"],
	findReplace: ["find", "replacement", "allSheets", "includeFormulas", "searchByRegex", "matchCase", "matchEntireCell", "range", "sheetId"],
	updateCells: ["rows"],
	appendCells: ["rows"],
	repeatCell: ["cell"],
	insertDimension: [],
	deleteDimension: [],
	deleteRange: [],
	mergeCells: [],
	sortRange: [],
	addChart: [],
	setBasicFilter: [],
	addConditionalFormatRule: [],
	autoResizeDimensions: [],
	updateBorders: [],
	pasteData: ["data", "html", "delimiter"],
	copyPaste: ["source", "destination", "pasteType"],
	cutPaste: ["source", "destination", "pasteType"],
};
const hasValue = (value) => value !== undefined && value !== null && value !== "" && !(typeof value === "object" && Object.keys(value).length === 0);

function unlistedFields(type, body) {
	if (!Object.hasOwn(SHEETS_KNOWN, type)) return [];
	return Object.entries(body)
		.filter(([key, value]) => !SHEETS_KNOWN[type].includes(key) && hasValue(value))
		.map(([key, value]) => __("{0}: {1}", [fieldLabel(key), typeof value === "string" ? value : JSON.stringify(value)]));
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
	// Its find, replacement and scope are given whole beside the sentence (DETAIL).
	findReplace: (body) => __("Replace “{0}” with “{1}”", [quote(body.find, 40), quote(body.replacement, 40)]),
	pasteData: (body) =>
		isOn(body.html)
			? __("Paste HTML, which can hold formulas, into a sheet")
			: pastedFormulas(body).length
				? __("Paste text, with formulas, into a sheet")
				: __("Paste text into a sheet"),
	copyPaste: () => __("Copy cells to another place"),
	cutPaste: () => __("Move cells to another place"),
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

// A type this table doesn't know may write anything: its name, and where its fields are.
const unknownRequest = (type) => __("{0} (open “Show all fields” to see what it sets)", [fieldLabel(type)]);

/** Each change as `{text, full}`: its sentence, and the user's text it quoted short, whole. */
export function describeRequests(requests) {
	return groupRequests(requests).map(({ type, body, boxText }) => {
		const full = [];
		const q = quoter(full);
		let text;
		if (boxText !== null) text = __("Add a text box “{0}”", [q(boxText)]);
		else text = Object.hasOwn(DESCRIBE, type) ? DESCRIBE[type](body, q) : unknownRequest(type);
		const detail = detailOf(type, body);
		full.push(...detail.full, ...unlistedFields(type, body));
		const links = [...new Set([...linksIn(body), ...detail.scan.flatMap(urlsIn)])];
		if (detail.network || detail.scan.some(reachesNetwork)) text = __("{0}, reaching the internet", [text]);
		if (links.length) text = __("{0}, linking to {1}", [text, links.join(", ")]);
		return { text, full };
	});
}
