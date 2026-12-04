import { describe, expect, it } from "vitest";
import {
	cardState,
	connectedCount,
	defaultSelection,
	grantedToolCount,
	hasAppsToAdd,
	initialSelection,
	permissionsToAllow,
	releaseBadge,
	requiredPlan,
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

	it("starts with the chosen app alone when it can be added, else the admin's defaults", () => {
		const google = {
			apps: [
				app("gmail", "available", { selected_by_default: true }),
				app("docs"),
				app("drive", "connected", { selected_by_default: true }),
			],
		};
		expect(initialSelection(google, "docs")).toEqual(["docs"]);
		expect(initialSelection(google, "gmail")).toEqual(["gmail"]);
		// A connected app, a key the listing no longer holds, or no chosen app: the defaults.
		expect(initialSelection(google, "drive")).toEqual(["gmail"]);
		expect(initialSelection(google, "sheets")).toEqual(["gmail"]);
		expect(initialSelection(google, null)).toEqual(["gmail"]);
		// A resumed sign-in before the catalog loads has a slug-only connector.
		expect(initialSelection({ slug: "google-workspace" }, "docs")).toEqual([]);
	});

	it("counts tools from granted apps only", () => {
		const apps = [
			{ granted: true, tool_count: 4 },
			{ granted: false, tool_count: 9 },
		];
		expect(grantedToolCount(apps)).toBe(4);
	});
});

describe("requiredPlan", () => {
	// RuntimeGate.check_marketplace_plan_tier's reason, as the marketplace hook builds it
	// (assistant_runtime_marketplace/runtime_hooks.py): with and without a current plan.
	it("reads the required plan from AR's key=value payload", () => {
		expect(requiredPlan("required_plan=Enterprise,current_plan=Team Basic")).toBe("Enterprise");
		expect(requiredPlan("required_plan=Team")).toBe("Team");
	});

	it("returns nothing for a payload without one", () => {
		for (const reason of ["", null, undefined, "current_plan=Free", "something else"]) {
			expect(requiredPlan(reason)).toBe("");
		}
	});
});

describe("permissionsToAllow", () => {
	// AR's catalog._listing sends each app's permissions as stripped, non-empty lines
	// (assistant_runtime agent/connectors/catalog.py:85,94-96).
	const google = {
		apps: [
			app("gmail", "available", { permissions: ["Read your email", "See your email address"] }),
			app("drive", "available", { permissions: ["Read your files", "See your email address"] }),
			app("calendar", "available", { permissions: [] }),
		],
	};

	it("lists the ticked apps' lines once each, in listing order", () => {
		expect(permissionsToAllow(google, ["drive", "gmail"])).toEqual([
			"Read your email",
			"See your email address",
			"Read your files",
		]);
	});

	it("leaves out apps that are not ticked", () => {
		expect(permissionsToAllow(google, ["drive"])).toEqual(["Read your files", "See your email address"]);
	});

	it("is empty when the ticked apps ask for nothing, or AR sends no permissions", () => {
		expect(permissionsToAllow(google, ["calendar"])).toEqual([]);
		expect(permissionsToAllow(google, [])).toEqual([]);
		// An AR before the app fields: no `permissions` key at all.
		expect(permissionsToAllow({ apps: [app("pages")] }, ["pages"])).toEqual([]);
	});

	it("reads a newline-joined text the same way", () => {
		const raw = { apps: [app("gmail", "available", { permissions: "Read your email\n\n Create drafts \n" })] };
		expect(permissionsToAllow(raw, ["gmail"])).toEqual(["Read your email", "Create drafts"]);
	});
});
