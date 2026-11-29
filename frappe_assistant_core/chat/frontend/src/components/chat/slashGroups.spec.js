import { describe, it, expect } from "vitest";
import { groupTemplates, toSections } from "./slashGroups";

const tpl = (name, extra = {}) => ({ name, title: name, description: "", ...extra });

// AR's list_prompts renames each platform prompt "platform:<name>", keeps the bare
// name as original_name and stamps server "platform" (assistant_runtime/api/prompts.py
// 535-540); a pack prompt also carries pack/packs (marketplace platform_content._with_packs).
const platform = (name, extra = {}) =>
	tpl(`platform:${name}`, { original_name: name, server: "platform", category: "sales-crm", ...extra });

describe("groupTemplates", () => {
	it("puts the same prompt name from two servers into two sections", () => {
		const g = groupTemplates([tpl("GitHub:review", { server: "GitHub" }), tpl("GitLab:review", { server: "GitLab" })], {
			usableServers: ["GitHub", "GitLab"],
		});
		expect(g.servers.map((s) => [s.label, s.items.map((t) => t.name)])).toEqual([
			["GitHub", ["GitHub:review"]],
			["GitLab", ["GitLab:review"]],
		]);
	});

	it("caps a server section at five matches", () => {
		const items = Array.from({ length: 6 }, (_, i) => tpl(`GitHub:p${i}`, { server: "GitHub" }));
		const g = groupTemplates(items, { usableServers: ["GitHub"] });
		expect(g.servers[0].items).toHaveLength(5);
	});

	it("drops prompts from a server that is not usable", () => {
		const g = groupTemplates([tpl("Gone:x", { server: "Gone" }), tpl("GitHub:y", { server: "GitHub" })], {
			usableServers: ["GitHub"],
		});
		expect(g.servers.map((s) => s.key)).toEqual(["GitHub"]);
	});

	it("drops a pinned prompt whose server is not usable", () => {
		const g = groupTemplates([tpl("Gone:x", { server: "Gone" })], { pinned: ["Gone:x"], usableServers: [] });
		expect(g.pinned).toEqual([]);
	});

	it("sorts the managed server first, then alphabetically", () => {
		const items = ["Zed", "Alpha", "Mid"].map((s) => tpl(`${s}:p`, { server: s }));
		const g = groupTemplates(items, { usableServers: ["Zed", "Alpha", "Mid"], managedServers: ["Zed"] });
		expect(g.servers.map((s) => s.key)).toEqual(["Zed", "Alpha", "Mid"]);
	});

	it("sends templates with neither pack nor server to other, and applies the query", () => {
		const g = groupTemplates([tpl("plain"), tpl("GitHub:review", { server: "GitHub" })], {
			usableServers: ["GitHub"],
			query: "rev",
		});
		expect(g.other).toEqual([]);
		expect(g.servers[0].items).toHaveLength(1);
		expect(groupTemplates([tpl("plain")], {}).other).toHaveLength(1);
	});

	it("numbers sections in render order", () => {
		const g = groupTemplates(
			[tpl("a", { pack: "services" }), tpl("S:b", { server: "S" }), tpl("c"), tpl("d")],
			{ pinned: ["d"], usableServers: ["S"] }
		);
		expect(toSections(g).map((s) => [s.key, s.startIndex])).toEqual([
			["pinned", 0],
			["pack-services", 1],
			["server-S", 2],
			["other", 3],
		]);
	});

	it("keeps platform prompts in other, their pack and pinned", () => {
		const g = groupTemplates(
			[
				platform("sales_analysis"),
				platform("bom_review", { pack: "manufacturing", packs: ["manufacturing"] }),
				platform("crm_analysis"),
				tpl("GitHub:review", { server: "GitHub" }),
			],
			{ pinned: ["platform:crm_analysis"], usableServers: ["GitHub"] }
		);
		expect(g.pinned.map((t) => t.name)).toEqual(["platform:crm_analysis"]);
		expect(g.packs.map((p) => [p.key, p.items.map((t) => t.name)])).toEqual([
			["manufacturing", ["platform:bom_review"]],
		]);
		expect(g.other.map((t) => t.name)).toEqual(["platform:sales_analysis"]);
		expect(g.servers.map((s) => s.key)).toEqual(["GitHub"]);
	});

	it("keeps every prompt while the connection list is not known", () => {
		const g = groupTemplates([tpl("GitHub:review", { server: "GitHub" }), platform("sales_analysis")], {
			pinned: ["GitHub:review"],
			usableServers: null,
		});
		expect(g.pinned.map((t) => t.name)).toEqual(["GitHub:review"]);
		expect(g.other.map((t) => t.name)).toEqual(["platform:sales_analysis"]);
	});
});
