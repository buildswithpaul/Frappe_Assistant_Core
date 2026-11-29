import { describe, expect, it } from "vitest";
import {
	cardState,
	connectedCount,
	defaultSelection,
	filterConnectors,
	grantedToolCount,
	hasAppsToAdd,
	releaseBadge,
} from "./connectorState";

const app = (app_key, state = "available", extra = {}) => ({ app_key, app_name: app_key, state, ...extra });

describe("connectorState", () => {
	it("reads Connect when no app is connected yet", () => {
		const connector = { plan_allowed: true, apps: [app("gmail"), app("drive")] };
		expect(cardState(connector)).toBe("connect");
		expect(connectedCount(connector)).toBe(0);
	});

	it("reads Connected with a manual app counted while others remain", () => {
		const connector = { plan_allowed: true, apps: [app("gmail"), app("drive", "connected_manually")] };
		expect(cardState(connector)).toBe("connected");
		expect(connectedCount(connector)).toBe(1);
		expect(hasAppsToAdd(connector)).toBe(true);
	});

	it("reads Connected with a count, and knows when apps remain", () => {
		const connector = {
			plan_allowed: true,
			apps: [app("gmail", "connected"), app("drive", "connected"), app("calendar")],
		};
		expect(cardState(connector)).toBe("connected");
		expect(connectedCount(connector)).toBe(2);
		expect(hasAppsToAdd(connector)).toBe(true);
		expect(hasAppsToAdd({ apps: [app("gmail", "connected")] })).toBe(false);
	});

	it("reads Connected, counting manual apps, when nothing is left to add", () => {
		// AR reports connected_manually when the user added an app's endpoint by hand.
		const connector = {
			plan_allowed: true,
			apps: [app("gmail", "connected_manually"), app("drive", "connected_manually")],
		};
		expect(cardState(connector)).toBe("connected");
		expect(connectedCount(connector)).toBe(2);
		expect(hasAppsToAdd(connector)).toBe(false);
	});

	it("reads Locked when the plan does not allow the connector", () => {
		expect(cardState({ plan_allowed: false, apps: [app("gmail", "connected")] })).toBe("locked");
	});

	it("badges Preview and Beta, not GA", () => {
		expect(releaseBadge({ release_label: "Preview" })).toBe("Preview");
		expect(releaseBadge({ release_label: "GA" })).toBe("");
		expect(releaseBadge({})).toBe("");
	});

	it("ticks the admin's defaults among available apps, else every available app", () => {
		const withDefaults = {
			apps: [
				app("gmail", "available", { selected_by_default: true }),
				app("drive", "connected", { selected_by_default: true }),
				app("calendar"),
			],
		};
		expect(defaultSelection(withDefaults)).toEqual(["gmail"]);
		expect(defaultSelection({ apps: [app("a"), app("b", "connected_manually")] })).toEqual(["a"]);
	});

	it("filters by category and by title, publisher or description", () => {
		const list = [
			{ title: "Google Workspace", publisher: "Google", category: "Productivity" },
			{ title: "GitHub", short_description: "Code and issues", category: "Developer" },
		];
		expect(filterConnectors(list, { query: "google" })).toHaveLength(1);
		expect(filterConnectors(list, { query: "issues" })[0].title).toBe("GitHub");
		expect(filterConnectors(list, { category: "Developer" })[0].title).toBe("GitHub");
	});

	it("counts tools from granted apps only", () => {
		const apps = [
			{ granted: true, tool_count: 4 },
			{ granted: false, tool_count: 9 },
		];
		expect(grantedToolCount(apps)).toBe(4);
	});
});
