import { describe, it, expect } from "vitest";

import { changeRows, updateChanges } from "./updateChanges";
import { TODO_RECORD, UPDATE_TODO } from "./previews.testdata";

describe("updateChanges", () => {
	it("lists each field update_document writes, in order", () => {
		expect(updateChanges(UPDATE_TODO)).toEqual([
			{ field: "status", value: "Closed" },
			{ field: "priority", value: "Low" },
		]);
	});

	it("keeps a field the update clears", () => {
		expect(updateChanges({ doctype: "ToDo", name: "TD-1", data: { description: "" } })).toEqual([{ field: "description", value: "" }]);
	});

	// Each of these has a body of its own in the field list: a diff, a notice, a table or record list.
	it.each([
		["several records", { documents: [{ doctype: "ToDo", name: "a", data: { status: "Closed" } }] }],
		["a check that saves nothing", { ...UPDATE_TODO, validate_only: true }],
		["find-and-replace edits", { doctype: "ToDo", name: "TD-1", edits: [{ field: "description", find: "a", replace: "b" }] }],
		["a rename", { doctype: "ToDo", name: "TD-1", data: { name: "TD-2", status: "Closed" } }],
		["a customisation", { doctype: "Server Script", name: "SS-1", data: { disabled: 1 } }],
		["a code field", { doctype: "Web Page", name: "home", data: { javascript: "x()" } }],
		["a child table", { doctype: "Sales Order", name: "SO-1", data: { items: [{ item_code: "A", qty: 1 }] } }],
		["a list of values", { doctype: "ToDo", name: "TD-1", data: { tags: ["a", "b"] } }],
		["no record name", { doctype: "ToDo", data: { status: "Closed" } }],
		["nothing to change", { doctype: "ToDo", name: "TD-1", data: {} }],
	])("is null for %s", (_label, input) => {
		expect(updateChanges(input)).toBeNull();
	});
});

describe("changeRows", () => {
	it("puts each field's value now beside the value it gets, and marks what stays the same", () => {
		const rows = changeRows(updateChanges(UPDATE_TODO), TODO_RECORD.values);
		expect(rows).toEqual([
			{ field: "status", label: "Status", before: "Open", after: "Closed", unchanged: false },
			{ field: "priority", label: "Priority", before: "Low", after: "Low", unchanged: true },
		]);
	});

	it("shows only the new value when the record could not be read", () => {
		expect(changeRows(updateChanges(UPDATE_TODO), null)).toEqual([
			{ field: "status", label: "Status", before: null, after: "Closed", unchanged: false },
			{ field: "priority", label: "Priority", before: null, after: "Low", unchanged: false },
		]);
	});

	it("shows only the new value of a field the record preview left out", () => {
		const [row] = changeRows([{ field: "salary", value: 10 }], { status: "Open" });
		expect(row.before).toBeNull();
		expect(row.after).toBe("10");
	});

	it("reads checks as Yes and No, and a cleared field as a dash", () => {
		const rows = changeRows(
			[
				{ field: "is_active", value: 0 },
				{ field: "description", value: "" },
			],
			{ is_active: 1, description: "Old" },
		);
		expect(rows.map(({ before, after }) => [before, after])).toEqual([
			["Yes", "No"],
			["Old", "—"],
		]);
	});
});
