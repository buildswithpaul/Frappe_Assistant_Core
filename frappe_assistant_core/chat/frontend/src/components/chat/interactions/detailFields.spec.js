import { describe, it, expect } from "vitest";
import { inlineList, isEmptyValue, looksLikeHtml, orderAppFields } from "./detailFields";

describe("detailFields", () => {
	it("treats empty and default values as empty, and 0 and text as values", () => {
		for (const v of ["", null, undefined, [], {}, false]) expect(isEmptyValue(v)).toBe(true);
		for (const v of [0, "0", "x", ["a"], { a: 1 }, true]) expect(isEmptyValue(v)).toBe(false);
	});

	it("puts required first, then values, then empties, each in input order", () => {
		const fields = { a: "", b: "x", c: "y", d: [], e: "z" };
		const { primary, overflow } = orderAppFields(fields, ["e", "a"], 2);
		expect(primary.map(([k]) => k)).toEqual(["a", "e"]);
		expect(overflow.map(([k]) => k)).toEqual(["b", "c", "d"]);
	});

	it("shows every required field even past the primary count", () => {
		const fields = { a: 1, b: 2, c: 3 };
		expect(orderAppFields(fields, ["a", "b", "c"], 1).primary).toHaveLength(3);
	});

	it("joins plain text lists only", () => {
		expect(inlineList(["a", "b"])).toBe("a, b");
		expect(inlineList([{ a: 1 }])).toBeNull();
		expect(inlineList([])).toBeNull();
	});

	it("spots markup", () => {
		expect(looksLikeHtml("<p>Hi</p>")).toBe(true);
		expect(looksLikeHtml("a < b and c > d")).toBe(false);
	});
});
