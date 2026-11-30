import { describe, expect, it } from "vitest";
import { groupConnections } from "./connectorGroups";

const row = (server_name, extra = {}) => ({ server_name, status: "Active", ...extra });

// Catalog entry shape: AR connectors.list (slug, title, icon).
const CATALOG = [
	{ slug: "google-workspace", title: "Google Workspace", icon: "https://x.example/g.svg" },
	{ slug: "notion", title: "Notion", icon: "https://x.example/n.svg" },
];

describe("groupConnections", () => {
	it("renders a single-app connector as one row carrying the connector's logo", () => {
		const entries = groupConnections([row("Notion", { connector: "notion" })], CATALOG);
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({ kind: "row", key: "Notion", icon: "https://x.example/n.svg" });
	});

	it("keeps a multi-app connector as one group, in the place of its first app", () => {
		const entries = groupConnections(
			[
				row("Acme"),
				row("Gmail", { connector: "google-workspace" }),
				row("Drive", { connector: "google-workspace" }),
			],
			CATALOG
		);
		expect(entries.map((e) => e.kind)).toEqual(["row", "group"]);
		expect(entries[1].rows.map((r) => r.server_name)).toEqual(["Gmail", "Drive"]);
		expect(entries[1].title).toBe("Google Workspace");
	});

	it("gives a row without a connector no logo", () => {
		expect(groupConnections([row("Acme")], CATALOG)[0].icon).toBeNull();
	});

	it("gives a single retired-connector row no logo", () => {
		const [entry] = groupConnections([row("Old", { connector: "retired" })], CATALOG);
		expect(entry).toMatchObject({ kind: "row", icon: null });
	});
});
