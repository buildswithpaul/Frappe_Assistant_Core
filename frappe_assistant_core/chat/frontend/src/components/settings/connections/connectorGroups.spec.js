import { describe, expect, it } from "vitest";
import { groupConnections, rowLogo } from "./connectorGroups";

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

describe("rowLogo", () => {
	// AR's catalog listing: each connector carries its apps, each app its own icon (Task 1).
	const WORKSPACE = {
		slug: "google-workspace",
		title: "Google Workspace",
		icon: "https://x.example/g.svg",
		apps: [
			{ app_key: "gmail", app_name: "Gmail", icon: "https://x.example/gmail.png" },
			{ app_key: "drive", app_name: "Google Drive", icon: null },
		],
	};

	it("gives a row its app's logo, with the connector's behind it", () => {
		const row = { server_name: "Gmail", connector: "google-workspace", connector_app: "gmail" };
		expect(rowLogo(row, [WORKSPACE])).toEqual({
			icon: "https://x.example/gmail.png",
			fallbackIcon: "https://x.example/g.svg",
			title: "Gmail",
		});
	});

	it("a row whose app left the catalog keeps the connector logo", () => {
		// AR keeps a connection row after its app is disabled or deleted from the connector.
		const row = { server_name: "Old Sites", connector: "google-workspace", connector_app: "sites" };
		expect(rowLogo(row, [WORKSPACE])).toEqual({ icon: "https://x.example/g.svg", fallbackIcon: null, title: "Old Sites" });
	});

	it("an app without its own icon shows the connector's", () => {
		const row = { server_name: "Google Drive", connector: "google-workspace", connector_app: "drive" };
		expect(rowLogo(row, [WORKSPACE])).toEqual({ icon: "https://x.example/g.svg", fallbackIcon: null, title: "Google Drive" });
	});

	it("a connection added by URL, or from a retired connector, has no logo but its name", () => {
		expect(rowLogo({ server_name: "Acme" }, [WORKSPACE])).toEqual({ icon: null, fallbackIcon: null, title: "Acme" });
		expect(rowLogo({ server_name: "Old", connector: "retired" }, [WORKSPACE])).toEqual({
			icon: null,
			fallbackIcon: null,
			title: "Old",
		});
	});
});
