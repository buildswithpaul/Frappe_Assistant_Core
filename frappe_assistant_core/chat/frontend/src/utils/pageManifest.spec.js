import { describe, expect, it } from "vitest";

import { readAllowed, writeAllowed } from "./pageManifest";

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

	it("refuses any method outside the record writes", () => {
		expect(writeAllowed(manifest, "frappe.core.doctype.user.user.reset_password", { user: "x" })).toBe(false);
	});
});
