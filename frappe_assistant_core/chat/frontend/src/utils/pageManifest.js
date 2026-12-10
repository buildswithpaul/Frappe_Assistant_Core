/**
 * What a marketplace page declared it may do, checked in the frame's bridge before any call is
 * sent. A page with a manifest is never asked about: a call it declared runs, any other is refused.
 */

// Doctypes no page may read or write, whatever its manifest declares. Mirrors DENIED_DOCTYPES in
// marketplace/manifest.py. The server also refuses every child table, which this side cannot see.
export const DENIED_DOCTYPES = new Set([
	// Who can sign in and what they may do.
	"User",
	"Role",
	"Has Role",
	"Role Profile",
	"Module Profile",
	"DocPerm",
	"Custom DocPerm",
	"User Permission",
	"DocShare",
	"Custom Role",
	"User Type",
	// Code that runs on the server, in Desk or on the website.
	"Server Script",
	"DocType",
	"Customize Form",
	"Workflow",
	"Assignment Rule",
	"Address Template",
	"Client Script",
	"Custom HTML Block",
	"Web Page",
	"Web Form",
	"Web Template",
	"Website Script",
	"Website Theme",
	"Print Format",
	"Letter Head",
	"Report",
	"Page",
	"Workspace",
	"Dashboard Chart Source",
	"Number Card",
	"Scheduled Job Type",
	"RQ Job",
	"Package",
	"Package Import",
	// Outbound channels and the data they send.
	"Webhook",
	"Notification",
	"Communication",
	"Email Account",
	"Email Domain",
	"Email Queue",
	"Newsletter",
	"Auto Email Report",
	"Data Import",
	"Data Export",
	"Integration Request",
	"SMS Settings",
	// Credentials, sign-in providers and backups that copy the site elsewhere.
	"Social Login Key",
	"OAuth Client",
	"Connected App",
	"Token Cache",
	"OAuth Bearer Token",
	"OAuth Authorization Code",
	"S3 Backup Settings",
	"Dropbox Settings",
	"Google Drive",
	// Site-wide settings and schema.
	"System Settings",
	"Website Settings",
	"Portal Settings",
	"Custom Field",
	"Property Setter",
	// This app's own records.
	"FAC Page",
	"FAC Skill",
	"Prompt Template",
	"FAC Marketplace Repo",
]);

// Every doctype of this app and its runtime companions: settings, credentials and records of use.
export const DENIED_PREFIXES = ["FAC ", "Assistant ", "Prompt "];

const fold = (name) => name.trim().toLowerCase();
const DENIED_FOLDED = new Set([...DENIED_DOCTYPES].map(fold));
const PREFIXES_FOLDED = DENIED_PREFIXES.map((prefix) => prefix.toLowerCase());

// Frappe finds a doctype whatever its case, so "user" or " User" is User.
export function isDenied(doctype) {
	if (typeof doctype !== "string") return true;
	const name = fold(doctype);
	return DENIED_FOLDED.has(name) || PREFIXES_FOLDED.some((prefix) => name.startsWith(prefix));
}

const declared = (list) => (Array.isArray(list) ? list : []);

// Reads that name no doctype and only answer about the viewer or a report's access.
const SELF_READS = new Set([
	"frappe_assistant_core.api.fac_page.my_roles",
	"frappe_assistant_core.api.fac_page.report_access",
]);

// The arguments each read takes from a page, from Frappe's signatures (frappe/client.py,
// frappe/desk/reportview.py, query_report.run, load.getdoc). Anything else is refused: some, such
// as get_list's expand or reportview's aggregate_on_doctype, read another doctype.
const LIST_KEYS = ["doctype", "fields", "filters", "or_filters", "order_by", "group_by", "debug"];
const READ_KEYS = {
	"frappe.client.get": ["doctype", "name", "filters", "parent"],
	"frappe.client.get_list": [...LIST_KEYS, "limit_start", "limit_page_length", "parent", "as_dict"],
	"frappe.client.get_count": ["doctype", "filters", "debug", "cache"],
	"frappe.client.get_value": ["doctype", "fieldname", "filters", "as_dict", "debug", "parent"],
	"frappe.client.get_single_value": ["doctype", "field"],
	"frappe.desk.reportview.get": [
		...LIST_KEYS,
		"start",
		"page_length",
		"limit",
		"limit_start",
		"limit_page_length",
		"with_comment_count",
	],
	"frappe.desk.reportview.get_count": ["doctype", "filters", "or_filters", "limit", "distinct", "debug"],
	"frappe.desk.query_report.run": ["report_name", "filters", "ignore_prepared_report", "are_default_filters"],
	"frappe.desk.form.load.getdoc": ["doctype", "name"],
	"frappe.client.has_permission": ["doctype", "docname", "perm_type"],
};

// A field of the read's own doctype: no table, link path, alias, function or wildcard.
const PLAIN_FIELD = /^[a-z0-9_]+$/i;
const ORDER_TERM = /^[a-z0-9_]+(\s+(asc|desc))?$/i;

const isPlainField = (value) => typeof value === "string" && PLAIN_FIELD.test(value);
const isScalar = (value) => value === null || ["string", "number", "boolean"].includes(typeof value);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const UNPARSED = Symbol("unparsed");
const LOOKS_STRUCTURED = /^\s*[[{]/;

// A JSON string as Frappe parses it, or UNPARSED.
function parsed(value) {
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return UNPARSED;
	}
}

function fieldsSafe(fields) {
	const list = parsed(fields);
	return Array.isArray(list) && list.every(isPlainField);
}

function fieldnameSafe(fieldname) {
	if (isPlainField(fieldname)) return true;
	return fieldsSafe(fieldname);
}

// order_by and group_by: a comma-separated string, or a list of terms.
function termsSafe(value, term) {
	const terms = typeof value === "string" ? value.split(",") : value;
	return Array.isArray(terms) && terms.every((item) => typeof item === "string" && term.test(item.trim()));
}

// One rule of a filter list: [field, value], [field, op, value] or [doctype, field, op, value, …],
// whose doctype must be the read's own; or a {field: value} object.
function filterRuleSafe(rule, target) {
	if (isObject(rule)) return Object.keys(rule).every(isPlainField);
	if (!Array.isArray(rule)) return false;
	if (rule.length === 2 || rule.length === 3) return isPlainField(rule[0]);
	if (rule.length >= 4) return rule[0] === target && isPlainField(rule[1]);
	return false;
}

function filtersSafe(filters, target, nameAllowed) {
	const value = parsed(filters);
	// Python's json.loads (Frappe v15) reads NaN and Infinity, which JSON.parse refuses, so a string
	// shaped as a list or object that does not parse here may still be a filter there.
	if (value === UNPARSED) return nameAllowed && !LOOKS_STRUCTURED.test(filters);
	// get_value reads a string that is not JSON, or a JSON string or number, as a record's name.
	if (typeof value === "string" || typeof value === "number") return nameAllowed;
	if (value === null) return true;
	if (Array.isArray(value)) return value.every((rule) => filterRuleSafe(rule, target));
	if (isObject(value)) return Object.keys(value).every(isPlainField);
	return false;
}

function reportFiltersSafe(filters) {
	const value = parsed(filters);
	return value === null || (isObject(value) && Object.keys(value).every(isPlainField));
}

// Whether every argument is one the method takes, shaped so it names only the target's own fields.
function argsSafe(manifest, method, payload, target) {
	const allowed = READ_KEYS[method];
	if (!allowed) return false;
	return Object.entries(payload).every(([key, value]) => {
		if (!allowed.includes(key)) return false;
		switch (key) {
			case "debug":
				return !value;
			case "fields":
				return fieldsSafe(value);
			case "fieldname":
				return fieldnameSafe(value);
			case "field":
				return isPlainField(value);
			case "order_by":
				return termsSafe(value, ORDER_TERM);
			case "group_by":
				return termsSafe(value, PLAIN_FIELD);
			case "filters":
				if (method === "frappe.desk.query_report.run") return reportFiltersSafe(value);
				return filtersSafe(value, target, method === "frappe.client.get_value");
			case "or_filters":
				return filtersSafe(value, target, false);
			case "parent":
				return typeof value === "string" && !isDenied(value) && declared(manifest?.reads).includes(value);
			default:
				return isScalar(value);
		}
	});
}

const SHORT_METHOD = {
	"frappe.client.set_value": "set_value",
	"frappe.client.insert": "insert",
	"frappe.client.delete": "delete",
	"frappe.client.submit": "submit",
	"frappe.client.cancel": "cancel",
};

function readTarget(method, payload) {
	if (method === "frappe.desk.query_report.run") return payload.report_name;
	return payload.doctype;
}

export function readAllowed(manifest, method, payload) {
	if (SELF_READS.has(method)) return true;
	if (!isObject(payload)) return false;
	const target = readTarget(method, payload);
	if (typeof target !== "string" || isDenied(target) || !declared(manifest?.reads).includes(target)) return false;
	return argsSafe(manifest, method, payload, target);
}

// The values a write sets: set_value's fieldname map and insert's doc. submit, cancel and delete set
// none (a submit that would change a field is refused before this).
function writeTarget(method, payload) {
	if (method === "frappe.client.set_value") {
		const values = isObject(payload.fieldname) ? payload.fieldname : {};
		return { doctype: payload.doctype, fields: Object.keys(values), values };
	}
	if (method === "frappe.client.insert") {
		const { doctype, ...values } = isObject(payload.doc) ? payload.doc : {};
		return { doctype, fields: Object.keys(values), values };
	}
	return { doctype: payload.doctype || payload.doc?.doctype, fields: [], values: {} };
}

// A list or object value would rewrite a Table field's child rows through the parent, which the
// manifest's field list does not scope, so a page may set plain values only.
const plainValue = (value) => value === null || typeof value !== "object";

export function writeAllowed(manifest, method, payload) {
	const short = SHORT_METHOD[method];
	if (!short || !payload) return false;
	const { doctype, fields, values } = writeTarget(method, payload);
	if (typeof doctype !== "string" || isDenied(doctype)) return false;
	if (!Object.values(values).every(plainValue)) return false;
	return declared(manifest?.writes).some(
		(rule) =>
			rule?.method === short &&
			rule.doctype === doctype &&
			fields.every((field) => declared(rule.fields).includes(field)),
	);
}
