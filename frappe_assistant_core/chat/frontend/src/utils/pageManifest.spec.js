import { describe, expect, it } from "vitest";

import { isDenied, readAllowed, writeAllowed } from "./pageManifest";

const manifest = {
	reads: ["Task", "Project", "Open Tasks Report"],
	writes: [{ method: "set_value", doctype: "Task", fields: ["status", "description"] }],
};

describe("readAllowed", () => {
	it("allows a read of a declared doctype", () => {
		expect(readAllowed(manifest, "frappe.client.get_list", { doctype: "Task" })).toBe(true);
	});

	it("refuses a read of an undeclared doctype", () => {
		expect(readAllowed(manifest, "frappe.client.get_list", { doctype: "Customer" })).toBe(false);
	});

	it("allows a declared report and refuses another", () => {
		expect(readAllowed(manifest, "frappe.desk.query_report.run", { report_name: "Open Tasks Report" })).toBe(true);
		expect(readAllowed(manifest, "frappe.desk.query_report.run", { report_name: "General Ledger" })).toBe(false);
	});

	it("allows the viewer's own role and access checks that name no doctype", () => {
		expect(readAllowed(manifest, "frappe_assistant_core.api.fac_page.my_roles", {})).toBe(true);
	});
});

describe("readAllowed on the shape of a read", () => {
	const todo = { reads: ["ToDo"], writes: [] };
	const list = (args) => readAllowed(todo, "frappe.client.get_list", { doctype: "ToDo", ...args });
	const value = (args) => readAllowed(todo, "frappe.client.get_value", { doctype: "ToDo", ...args });

	it("allows an ordinary read of plain fields, filters and order", () => {
		const args = { fields: ["name", "description"], filters: { status: "Open" }, order_by: "modified desc" };
		expect(list(args)).toBe(true);
		expect(list({ fields: '["name"]', filters: '[["status", "=", "Open"]]', limit_page_length: 20 })).toBe(true);
		expect(list({ filters: [["ToDo", "status", "=", "Open"]], group_by: "status" })).toBe(true);
	});

	it("refuses a key the read methods do not take, and debug", () => {
		expect(list({ expand: ["owner"] })).toBe(false);
		expect(list({ aggregate_on_doctype: "User" })).toBe(false);
		expect(list({ debug: 1 })).toBe(false);
		expect(readAllowed(todo, "frappe.client.get", { doctype: "ToDo", name: "T-1", fields: ["name"] })).toBe(false);
	});

	it.each([
		["a backticked table", "`tabUser`.`api_key`"],
		["a dotted link field", "assigned_by.full_name"],
		["an aggregate", "count(*)"],
		["an alias", "name as x"],
		["a wildcard", "*"],
	])("refuses %s in fields", (_, field) => {
		expect(list({ fields: ["name", field] })).toBe(false);
	});

	it("refuses a field object and a fieldname that is not plain", () => {
		expect(list({ fields: [{ COUNT: "*" }] })).toBe(false);
		expect(value({ fieldname: "status" })).toBe(true);
		expect(value({ fieldname: ["status", "owner.full_name"] })).toBe(false);
		expect(value({ fieldname: '["status", "`tabUser`.name"]' })).toBe(false);
		expect(value({ fieldname: { status: 1 } })).toBe(false);
	});

	it("refuses an order or group term that is not a plain field", () => {
		expect(list({ order_by: "modified desc, name asc" })).toBe(true);
		expect(list({ order_by: "`tabUser`.name desc" })).toBe(false);
		expect(list({ order_by: "(select 1)" })).toBe(false);
		expect(list({ group_by: "owner.name" })).toBe(false);
	});

	it.each([
		["a child-table filter tuple", [["ToDo Item", "item_code", "=", "x"]]],
		["a dotted field in a list filter", [["owner.full_name", "=", "x"]]],
		["a dotted key in a filter dict", { "owner.full_name": "x" }],
		["a backticked key in a filter dict", { "`tabUser`.name": "x" }],
		["a raw condition string in a filter list", ["1=1"]],
	])("refuses %s", (_, filters) => {
		expect(list({ filters })).toBe(false);
		expect(list({ or_filters: filters })).toBe(false);
	});

	it("refuses a filter or fields JSON string that does not parse", () => {
		expect(list({ filters: '[["status", "=", "Open"' })).toBe(false);
		expect(list({ fields: "name" })).toBe(false);
	});

	it.each([
		["NaN", '[["User", "name", "like", "a%"], ["ToDo", "name", "not in", ["x", NaN]]]'],
		["Infinity", '{"status": Infinity, "`tabUser`.name": "x"}'],
		["-Infinity behind whitespace", '  [["FAC Installed Pack", "status", "=", "x"], ["x", "=", -Infinity]]'],
	])("refuses a get_value filter string with %s, which Python's json.loads reads as filters", (_, filters) => {
		expect(value({ fieldname: "status", filters })).toBe(false);
	});

	it("reads a plain string filter of get_value as the record's name", () => {
		expect(value({ fieldname: "status", filters: "T-0001" })).toBe(true);
	});

	it("allows a parent only when it is declared too", () => {
		const child = { reads: ["ToDo Item", "ToDo"], writes: [] };
		const args = { doctype: "ToDo Item", fields: ["name"], parent: "ToDo" };
		expect(readAllowed(child, "frappe.client.get_list", args)).toBe(true);
		expect(readAllowed(child, "frappe.client.get_list", { ...args, parent: "Sales Invoice" })).toBe(false);
	});

	it("refuses report filters keyed by anything but plain names", () => {
		const reports = { reads: ["Open Tasks Report"], writes: [] };
		const run = (args) =>
			readAllowed(reports, "frappe.desk.query_report.run", { report_name: "Open Tasks Report", ...args });
		expect(run({ filters: { company: "Tq3c", from_date: "2026-01-01" } })).toBe(true);
		expect(run({ filters: { "`tabUser`.name": "x" } })).toBe(false);
		expect(run({ custom_columns: [] })).toBe(false);
	});
});

describe("isDenied", () => {
	it.each([
		"User",
		"FAC Installed Pack",
		"Assistant Core Settings",
		"FAC Marketplace Repo",
		"Prompt Category",
		"Prompt Template Argument",
		"fac installed pack",
		" User",
		"USER ",
		"assistant core settings",
	])("denies %j", (doctype) => {
		expect(isDenied(doctype)).toBe(true);
	});

	it.each([
		"Custom HTML Block",
		"Web Page",
		"Role Profile",
		"DocShare",
		"Auto Email Report",
		"Report",
		"DocType",
		"Workflow",
	])(
		"denies %j, which runs code or changes access",
		(doctype) => {
			expect(isDenied(doctype)).toBe(true);
		},
	);

	it("allows an ordinary doctype, including one that only contains FAC", () => {
		expect(isDenied("ToDo")).toBe(false);
		expect(isDenied("FACT Sheet")).toBe(false);
	});

	it.each(["FAC Installed Pack", "Assistant Core Settings", "fac installed pack", " User"])(
		"refuses reads and writes of %j even when declared",
		(doctype) => {
			const bad = { reads: [doctype], writes: [{ method: "set_value", doctype, fields: ["title"] }] };
			expect(readAllowed(bad, "frappe.client.get_list", { doctype })).toBe(false);
			expect(
				writeAllowed(bad, "frappe.client.set_value", { doctype, name: "x", fieldname: { title: "y" } }),
			).toBe(false);
		},
	);
});

describe("writeAllowed", () => {
	it("allows a set_value of declared fields", () => {
		const payload = { doctype: "Task", name: "T-1", fieldname: { status: "Completed" } };
		expect(writeAllowed(manifest, "frappe.client.set_value", payload)).toBe(true);
	});

	it("refuses a set_value that touches an undeclared field", () => {
		const payload = { doctype: "Task", name: "T-1", fieldname: { status: "Completed", owner: "x" } };
		expect(writeAllowed(manifest, "frappe.client.set_value", payload)).toBe(false);
	});

	it("refuses an undeclared method on a declared doctype", () => {
		expect(writeAllowed(manifest, "frappe.client.delete", { doctype: "Task", name: "T-1" })).toBe(false);
	});

	it("refuses a denylisted doctype even when the manifest declares it", () => {
		const bad = { reads: [], writes: [{ method: "set_value", doctype: "User", fields: ["enabled"] }] };
		const payload = { doctype: "User", name: "a@example.invalid", fieldname: { enabled: 0 } };
		expect(writeAllowed(bad, "frappe.client.set_value", payload)).toBe(false);
	});

	it("refuses a write to FAC Marketplace Repo even when declared", () => {
		const bad = {
			reads: [],
			writes: [{ method: "set_value", doctype: "FAC Marketplace Repo", fields: ["auto_update"] }],
		};
		const payload = { doctype: "FAC Marketplace Repo", name: "r1", fieldname: { auto_update: 1 } };
		expect(writeAllowed(bad, "frappe.client.set_value", payload)).toBe(false);
	});

	it.each([
		["a list", [{ link_doctype: "User", link_name: "a@example.invalid" }]],
		["an object", { role: "System Manager" }],
	])("refuses a set_value whose value is %s, which would rewrite child rows", (_label, value) => {
		const table = { reads: [], writes: [{ method: "set_value", doctype: "Task", fields: ["depends_on"] }] };
		const payload = { doctype: "Task", name: "T-1", fieldname: { depends_on: value } };
		expect(writeAllowed(table, "frappe.client.set_value", payload)).toBe(false);
	});

	it("refuses an insert that carries child rows and allows one of plain values", () => {
		const fields = ["subject", "depends_on"];
		const insert = { reads: [], writes: [{ method: "insert", doctype: "Task", fields }] };
		const rows = { doc: { doctype: "Task", subject: "x", depends_on: [{ task: "T-2" }] } };
		expect(writeAllowed(insert, "frappe.client.insert", rows)).toBe(false);
		const plain = { doc: { doctype: "Task", subject: "x", depends_on: null } };
		expect(writeAllowed(insert, "frappe.client.insert", plain)).toBe(true);
	});

	it("refuses any method outside the record writes", () => {
		expect(writeAllowed(manifest, "frappe.core.doctype.user.user.reset_password", { user: "x" })).toBe(false);
	});
});
