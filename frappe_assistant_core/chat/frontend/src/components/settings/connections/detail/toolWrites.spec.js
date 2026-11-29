import { describe, expect, it } from "vitest";
import { asksWrites, switchWrites } from "./toolWrites";

// `state` as deriveAccess returns it (accessLevel.js); names are bare, as AR's
// tool_details lists them (assistant_runtime/api/users/mcp_servers.py:806-809).
const STATE = {
	search: { kind: "read", on: true, asks: false },
	send: { kind: "change", on: true, asks: true },
	post: { kind: "change", on: false, asks: false },
	lookup: { kind: "read", on: false, asks: false },
};

const ctx = (overrides = {}) => ({
	state: STATE,
	level: "ask",
	preferences: {},
	blocked: new Set(),
	...overrides,
});

describe("switchWrites", () => {
	it("turning a tool off adds it to the full blocked list and writes no preference", () => {
		expect(switchWrites(["send"], false, ctx({ blocked: new Set(["stale"]) }))).toEqual({
			blocked: ["stale", "send"],
			preferences: {},
		});
	});

	it("turning off a tool already blocked writes nothing", () => {
		expect(switchWrites(["post"], false, ctx({ blocked: new Set(["post"]) }))).toEqual({
			blocked: null,
			preferences: {},
		});
	});

	it("turning on a blocked tool with no stored block only removes it from the list", () => {
		expect(switchWrites(["post"], true, ctx({ blocked: new Set(["post", "x"]) }))).toEqual({
			blocked: ["x"],
			preferences: {},
		});
	});

	it("turning on a change tool stored as block writes the level's value", () => {
		const blockedPref = { post: "block" };
		expect(switchWrites(["post"], true, ctx({ preferences: blockedPref, level: "full" }))).toEqual({
			blocked: null,
			preferences: { post: "always_allow" },
		});
		expect(switchWrites(["post"], true, ctx({ preferences: blockedPref, level: "ask" })).preferences).toEqual({
			post: "ask",
		});
	});

	it("a change tool turned back on asks when the level is read_only or none", () => {
		const blockedPref = { post: "block" };
		["read_only", null].forEach((level) =>
			expect(switchWrites(["post"], true, ctx({ preferences: blockedPref, level })).preferences).toEqual({
				post: "ask",
			})
		);
	});

	it("a read tool stored as block runs freely when turned back on, whatever the level", () => {
		["read_only", "ask", "full", null].forEach((level) =>
			expect(
				switchWrites(["lookup"], true, ctx({ preferences: { lookup: "block" }, level })).preferences
			).toEqual({ lookup: "always_allow" })
		);
	});

	it("turning on a tool both blocked and stored as block writes both, list first in the result", () => {
		expect(
			switchWrites(["post"], true, ctx({ preferences: { post: "block" }, blocked: new Set(["post"]) }))
		).toEqual({ blocked: [], preferences: { post: "ask" } });
	});

	it("a group toggle is one list and the preferences it needs", () => {
		const preferences = { post: "block", lookup: "block", search: "ask" };
		const blocked = new Set(["send", "post"]);
		expect(switchWrites(["send", "post"], true, ctx({ preferences, blocked, level: "full" }))).toEqual({
			blocked: [],
			preferences: { post: "always_allow" },
		});
		expect(switchWrites(["search", "lookup"], false, ctx({ preferences, blocked }))).toEqual({
			blocked: ["send", "post", "search", "lookup"],
			preferences: {},
		});
	});
});

describe("asksWrites", () => {
	it("a change tool asks or runs freely", () => {
		expect(asksWrites("send", true, ctx())).toEqual({ blocked: null, preferences: { send: "ask" } });
		expect(asksWrites("send", false, ctx())).toEqual({
			blocked: null,
			preferences: { send: "always_allow" },
		});
	});

	it("a read tool can only be told to stop asking", () => {
		expect(asksWrites("search", false, ctx()).preferences).toEqual({ search: "always_allow" });
		expect(asksWrites("search", true, ctx()).preferences).toEqual({ search: "always_allow" });
	});
});
