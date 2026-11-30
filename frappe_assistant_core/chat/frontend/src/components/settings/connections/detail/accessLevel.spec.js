import { describe, expect, it } from "vitest";
import { LEVELS, deriveAccess, levelWrites } from "./accessLevel";

// Tool shape mirrors chat/api/tools.py `_tool_to_ui_dict` (read_only: bool, line 49)
// and AR test_mcp_server tool_details (assistant_runtime/api/users/mcp_servers.py:806-809).
const read = (name) => ({ name, read_only: true });
const change = (name) => ({ name, read_only: false });
const derive = (tools, preferences = {}, blocked = []) =>
	deriveAccess({ tools, preferences, blocked: new Set(blocked) });

describe("deriveAccess", () => {
	it("exposes the three levels in order", () => {
		expect(LEVELS).toEqual(["read_only", "ask", "full"]);
	});

	it("is 'ask' with no exceptions when every change tool asks (or has no preference)", () => {
		const result = derive([read("search"), change("send"), change("drop")], { send: "ask" });
		expect(result.level).toBe("ask");
		expect(result.exceptions).toEqual([]);
		expect(result.state.send).toEqual({ kind: "change", on: true, asks: true });
		expect(result.state.search).toEqual({ kind: "read", on: true, asks: false });
	});

	it("is 'read_only' when every change tool is blocked", () => {
		const result = derive([read("search"), change("send"), change("drop")], {}, ["send", "drop"]);
		expect(result.level).toBe("read_only");
		expect(result.exceptions).toEqual([]);
		expect(result.state.send.on).toBe(false);
	});

	it("is 'full' with one exception when one change tool is blocked by preference", () => {
		const result = derive([change("a"), change("b"), change("c")], {
			a: "always_allow",
			b: "always_allow",
			c: "block",
		});
		expect(result.level).toBe("full");
		expect(result.exceptions).toEqual(["c"]);
		expect(result.state.c.on).toBe(false);
	});

	it("flags a read tool with preference 'ask' as an exception that asks", () => {
		const result = derive([read("search"), change("send")], { search: "ask" });
		expect(result.exceptions).toEqual(["search"]);
		expect(result.state.search).toEqual({ kind: "read", on: true, asks: true });
	});

	it("flags a blocked read tool as an exception", () => {
		const result = derive([read("search"), change("send")], {}, ["search"]);
		expect(result.exceptions).toEqual(["search"]);
		expect(result.state.search.on).toBe(false);
	});

	it("breaks a 2/2 tie toward 'ask'", () => {
		const result = derive([change("a"), change("b"), change("c"), change("d")], {
			a: "always_allow",
			b: "always_allow",
			c: "ask",
			d: "ask",
		});
		expect(result.level).toBe("ask");
		expect(result.exceptions).toEqual(["a", "b"]);
	});

	it("breaks a read_only/full tie toward 'read_only'", () => {
		const result = derive([change("a"), change("b")], { a: "always_allow" }, ["b"]);
		expect(result.level).toBe("read_only");
	});

	it("breaks an ask/read_only tie toward 'ask'", () => {
		const result = derive([change("a"), change("b")], { a: "ask" }, ["b"]);
		expect(result.level).toBe("ask");
	});

	it("breaks a 1/1/1 three-way tie toward 'ask'", () => {
		const result = derive([change("a"), change("b"), change("c")], { a: "always_allow", b: "ask" }, ["c"]);
		expect(result.level).toBe("ask");
	});

	it("has a null level when there are no change tools", () => {
		const result = derive([read("search"), read("list")]);
		expect(result.level).toBeNull();
		expect(result.exceptions).toEqual([]);
	});
});

describe("levelWrites", () => {
	const tools = [read("search"), read("list"), change("send"), change("drop")];
	const current = { blocked: new Set(["list"]), preferences: {} };

	it("'full' keeps a blocked read tool blocked and allows every change tool", () => {
		expect(levelWrites("full", tools, current)).toEqual({
			blocked: ["list"],
			preferences: { send: "always_allow", drop: "always_allow" },
		});
	});

	it("'ask' sets every change tool to ask", () => {
		expect(levelWrites("ask", tools, current)).toEqual({
			blocked: ["list"],
			preferences: { send: "ask", drop: "ask" },
		});
	});

	it("'read_only' blocks every change tool, keeps read blocks, writes no preferences", () => {
		expect(levelWrites("read_only", tools, current)).toEqual({
			blocked: ["list", "send", "drop"],
			preferences: {},
		});
	});
});

describe("levelWrites turning blocked change tools back on", () => {
	const tools = [read("search"), read("list"), change("send"), change("drop")];
	// A change tool hidden via the blocked list, another via preference "block".
	const current = { blocked: new Set(["list", "send"]), preferences: { drop: "block" } };

	it.each([
		["ask", "ask"],
		["full", "always_allow"],
	])("'%s' unblocks both change tools and sets their preference", (level, preference) => {
		expect(levelWrites(level, tools, current)).toEqual({
			blocked: ["list"],
			preferences: { send: preference, drop: preference },
		});
	});

	it("'read_only' blocks both change tools", () => {
		const writes = levelWrites("read_only", tools, current);
		expect(writes.blocked).toEqual(["list", "send", "drop"]);
		expect(writes.preferences).toEqual({});
	});

	it.each(LEVELS)("round-trips through deriveAccess for '%s'", (level) => {
		const writes = levelWrites(level, tools, current);
		const result = deriveAccess({ tools, preferences: writes.preferences, blocked: new Set(writes.blocked) });
		expect(result.level).toBe(level);
		// Only the read tool that `current` already blocked remains an exception.
		expect(result.exceptions).toEqual(["list"]);
	});

	it.each(LEVELS)("keeps a stale blocked name outside `tools` for '%s'", (level) => {
		const stale = { blocked: new Set(["gone", "list"]), preferences: {} };
		expect(levelWrites(level, tools, stale).blocked).toContain("gone");
		expect(levelWrites(level, tools, stale).blocked).toContain("list");
	});
});
