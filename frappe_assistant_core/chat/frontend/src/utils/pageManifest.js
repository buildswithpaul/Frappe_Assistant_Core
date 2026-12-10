/**
 * What a marketplace page declared it may do, checked in the frame's bridge before any call is
 * sent. A page with a manifest is never asked about: a call it declared runs, any other is refused.
 */

// Doctypes no page may write, whatever its manifest declares: who can sign in and what they may
// do, code that runs on the server, and outbound channels.
export const DENIED_DOCTYPES = new Set([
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
]);

// Reads that name no doctype and only answer about the viewer or a report's access.
const SELF_READS = new Set([
	"frappe_assistant_core.api.fac_page.my_roles",
	"frappe_assistant_core.api.fac_page.report_access",
]);

const SHORT_METHOD = {
	"frappe.client.set_value": "set_value",
	"frappe.client.insert": "insert",
	"frappe.client.delete": "delete",
	"frappe.client.submit": "submit",
	"frappe.client.cancel": "cancel",
};

const declared = (list) => (Array.isArray(list) ? list : []);

function readTarget(method, payload) {
	if (method === "frappe.desk.query_report.run") return payload.report_name;
	return payload.doctype;
}

export function readAllowed(manifest, method, payload) {
	if (SELF_READS.has(method)) return true;
	const target = readTarget(method, payload || {});
	return typeof target === "string" && declared(manifest?.reads).includes(target);
}

function writeTarget(method, payload) {
	if (method === "frappe.client.set_value") {
		return { doctype: payload.doctype, fields: Object.keys(payload.fieldname || {}) };
	}
	if (method === "frappe.client.insert") {
		const doc = payload.doc || {};
		return { doctype: doc.doctype, fields: Object.keys(doc).filter((key) => key !== "doctype") };
	}
	return { doctype: payload.doctype || payload.doc?.doctype, fields: [] };
}

export function writeAllowed(manifest, method, payload) {
	const short = SHORT_METHOD[method];
	if (!short || !payload) return false;
	const { doctype, fields } = writeTarget(method, payload);
	if (typeof doctype !== "string" || DENIED_DOCTYPES.has(doctype)) return false;
	return declared(manifest?.writes).some(
		(rule) =>
			rule?.method === short &&
			rule.doctype === doctype &&
			fields.every((field) => declared(rule.fields).includes(field)),
	);
}
