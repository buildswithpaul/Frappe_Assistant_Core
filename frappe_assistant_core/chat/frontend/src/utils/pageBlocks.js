/**
 * The tools a FAC Page uses to read records and let people type into them: a list read that
 * answers null when the viewer may not read the doctype, whether the viewer may change a record,
 * who changed it last, inline editing of a text field or a child table, and a period picker; and the tracker blocks (summary, legend, rows, link, stageCell, rollUp) for things
 * moving through states. Bundled with fac.chart and fac.report (pageFacBundle.js), so Desk, the chat panel and a
 * personal page's frame run the same code.
 *
 * Each tool uses only what Desk's frappe and the chat's stand-in both offer: frappe.call,
 * frappe.db.get_doc and frappe.datetime.str_to_user. Saves go through frappe.client, so the
 * server's permission checks decide them; on a personal page each one asks the user first.
 * canWrite only decides whether an edit control is shown.
 */
import { __ } from "@/utils/i18n";

import { makeEditors } from "./pageEditList";
import { fetchTransport, isRefusal } from "./pageFetchTransport";
import { rows } from "./pageRows";
import { makeLink } from "./pageRecordLink";
import { rollUp, stageCell } from "./pageStages";
import { legend, summary } from "./pageSummary";

const message = (r) => r?.message;
let pickers = 0;

/**
 * A period select the page fills with its periods. A change the user makes calls onChange; set()
 * changes it from the page without calling it, so a page can follow Present mode or a link.
 */
function periodPicker(root, { options = [], value, onChange, label = __("Period") } = {}) {
	const id = `mk-period-${++pickers}`;
	const field = document.createElement("div");
	field.className = "mk-field mk-period";
	const caption = document.createElement("label");
	caption.htmlFor = id;
	caption.textContent = label;
	const select = document.createElement("select");
	select.id = id;
	for (const option of options) {
		const item = document.createElement("option");
		item.value = typeof option === "string" ? option : option.value;
		item.textContent = typeof option === "string" ? option : option.label ?? option.value;
		select.append(item);
	}
	if (value !== undefined) select.value = value;
	select.addEventListener("change", () => onChange?.(select.value));
	field.append(caption, select);
	root.append(field);
	return {
		value: () => select.value,
		set(next) {
			select.value = next;
		},
	};
}

/** The page tools for a page whose script sees `frappe`; `openRecord` opens a record from a link. */
export function makeBlocks(frappe, options = {}) {
	/**
	 * fac.list(doctype, {fields, filters, order_by, limit, parent_doctype}): the rows, as
	 * frappe.db.get_list reads them but every row unless `limit` says otherwise; or null when the
	 * server refuses this viewer the read, with no dialog and no page error. Any other failure rejects.
	 */
	async function list(doctype, args = {}) {
		try {
			const r = await frappe.call({
				method: "frappe.client.get_list",
				type: "GET",
				args: {
					doctype,
					fields: args.fields || ["name"],
					filters: args.filters,
					order_by: args.order_by,
					limit_page_length: args.limit ?? 0,
					parent: args.parent_doctype,
				},
				quiet_refusal: true,
			});
			// null means refused, so an empty answer is an empty list.
			return message(r) || [];
		} catch (error) {
			if (isRefusal(error)) return null;
			throw error;
		}
	}

	async function canWrite(doctype, name) {
		try {
			const r = await frappe.call({
				method: "frappe.client.has_permission",
				type: "GET",
				args: { doctype, docname: name, perm_type: "write" },
			});
			return Boolean(message(r)?.has_permission);
		} catch {
			return false;
		}
	}

	// The viewer's roles, read once per page run: whether to show Edit on a unit's record. The
	// page's Server Script still refuses a save by anyone outside the unit's team.
	let roles = null;
	async function hasRole(role) {
		if (!role) return false;
		try {
			roles = roles || frappe.call({ method: "frappe_assistant_core.api.fac_page.my_roles", type: "GET", args: {} });
			return (message(await roles) || []).includes(role);
		} catch {
			roles = null;
			return false;
		}
	}

	function updated(doc = {}) {
		if (!doc.modified_by) return "";
		const when = doc.modified ? frappe.datetime.str_to_user(doc.modified) : "";
		return when ? __("Updated by {0} · {1}", [doc.modified_by, when]) : __("Updated by {0}", [doc.modified_by]);
	}

	return {
		list,
		canWrite,
		hasRole,
		updated,
		...makeEditors(frappe, canWrite),
		periodPicker,
		summary,
		legend,
		rows,
		stageCell,
		rollUp,
		link: makeLink(options.openRecord),
	};
}

/**
 * The page tools for the fac-pages Desk page. Desk's frappe.call opens its message dialog over the
 * page for a refused call, and for a 403 also routes away from it, losing what the user typed; so
 * these send their calls with fetch, as the user, and show the server's reason inline instead.
 */
export function deskBlocks(deskFrappe, getCsrfToken) {
	const transport = fetchTransport(getCsrfToken);
	const call = ({ method, type, args }) =>
		(String(type || "POST").toUpperCase() === "GET" ? transport.get(method, args) : transport.post(method, args)).then(
			(message) => ({ message }),
		);
	return makeBlocks({
		call,
		db: { get_doc: (doctype, name) => transport.get("frappe.client.get", { doctype, name }) },
		datetime: deskFrappe.datetime,
	});
}
