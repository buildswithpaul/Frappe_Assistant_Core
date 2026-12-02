import { describe, expect, it } from "vitest";

import { CATEGORY_ORDER, directoryCategories, directorySections, matchesQuery, toAppEntries } from "./appDirectory";

const app = (key, extra = {}) => ({ app_key: key, app_name: key.toUpperCase(), description: `${key} desc`, state: "available", ...extra });

const connector = (slug, extra = {}) => ({
	slug,
	title: `${slug} suite`,
	icon: `/icons/${slug}.svg`,
	category: "Productivity",
	plan_allowed: true,
	apps: [],
	...extra,
});

const google = () =>
	connector("google", {
		title: "Google Workspace",
		apps: [
			app("gmail", { icon: "/icons/gmail.svg", category: "Communication", featured: true, sort_order: 2, is_new: true }),
			app("drive", { sort_order: 1 }),
		],
	});

describe("toAppEntries", () => {
	it("one entry per enabled app with icon and category fallbacks", () => {
		const entries = toAppEntries([google()], []);
		expect(entries.map((e) => e.id)).toEqual(["google:gmail", "google:drive"]);
		const [gmail, drive] = entries;
		expect(gmail).toMatchObject({
			slug: "google",
			appKey: "gmail",
			name: "GMAIL",
			description: "gmail desc",
			icon: "/icons/gmail.svg",
			fallbackIcon: "/icons/google.svg",
			category: "Communication",
			featured: true,
			sortOrder: 2,
			isNew: true,
			state: "available",
			serverName: null,
		});
		expect(drive).toMatchObject({ icon: "/icons/google.svg", fallbackIcon: null, category: "Productivity" });
	});

	it("an older AR's apps fall back to their connector", () => {
		const entries = toAppEntries([connector("notes", { apps: [app("pad")] })], []);
		expect(entries[0]).toMatchObject({
			icon: "/icons/notes.svg",
			fallbackIcon: null,
			category: "Productivity",
			featured: false,
			isNew: false,
		});
		expect(directorySections(entries, {}).map((s) => s.id)).toEqual(["productivity"]);
	});

	it("an app and connector with no icon or category read null and Other", () => {
		const bare = { slug: "bare", title: "Bare", apps: [app("one")] };
		expect(toAppEntries([bare], [])[0]).toMatchObject({ icon: null, fallbackIcon: null, category: "Other" });
	});

	it("a connector with no apps adds no entries", () => {
		expect(toAppEntries([connector("empty"), connector("nil", { apps: undefined })], [])).toEqual([]);
	});

	it("a connected app whose sign-in broke reads reauth", () => {
		const rows = [
			{ connector: "google", connector_app: "gmail", status: "Token Expired", server_name: "gmail-srv" },
			{ connector: "google", connector_app: "drive", status: "Active", server_name: "drive-srv" },
		];
		const connected = google();
		connected.apps.forEach((a) => (a.state = "connected"));
		const [gmail, drive] = toAppEntries([connected], rows);
		expect(gmail).toMatchObject({ state: "reauth", serverName: "gmail-srv" });
		expect(drive).toMatchObject({ state: "connected", serverName: "drive-srv" });
	});

	it("via names the connector only when it has several apps", () => {
		const [gmail] = toAppEntries([google()], []);
		expect(gmail.via).toEqual({ title: "Google Workspace", icon: "/icons/google.svg" });
		const [solo] = toAppEntries([connector("solo", { apps: [app("only")] })], []);
		expect(solo.via).toBeNull();
	});

	it("a locked connector's apps are locked with the plan line", () => {
		const locked = connector("pro", {
			plan_allowed: false,
			plan_reason: "required_plan=Enterprise,current_plan=Team Basic",
			apps: [app("one")],
		});
		const [entry] = toAppEntries([locked, connector("free", { apps: [app("two")] })], []).filter(
			(e) => e.slug === "pro"
		);
		expect(entry.locked).toBe(true);
		expect(entry.lockLine).toBe("Available on Enterprise");
		expect(toAppEntries([connector("free", { apps: [app("two")] })], [])[0]).toMatchObject({ locked: false });
	});
});

describe("directorySections", () => {
	const catalog = () => [
		connector("a", {
			apps: [
				app("zed", { category: "Finance", sort_order: 1 }),
				app("beta", { category: "Communication", sort_order: 5, featured: true }),
				app("alpha", { category: "Communication", sort_order: 5 }),
				app("first", { category: "Communication", sort_order: 1 }),
				app("misc", { category: "Mystery" }),
			],
		}),
	];

	it("featured first, then categories in order, apps by sort order then name", () => {
		const sections = directorySections(toAppEntries(catalog(), []), {});
		expect(sections.map((s) => s.id)).toEqual(["featured", "communication", "finance", "other"]);
		expect(sections[0].title).toBe("Featured");
		expect(sections[1].apps.map((e) => e.appKey)).toEqual(["first", "alpha", "beta"]);
	});

	it("an unlisted category falls under Other, last", () => {
		const sections = directorySections(toAppEntries(catalog(), []), {});
		expect(CATEGORY_ORDER.at(-1)).toBe("Other");
		expect(directoryCategories(toAppEntries(catalog(), []))).toEqual(["Communication", "Finance", "Other"]);
		expect(sections.at(-1).apps.map((e) => e.appKey)).toEqual(["misc"]);
	});

	it("a featured app also appears in its category", () => {
		const sections = directorySections(toAppEntries(catalog(), []), {});
		expect(sections[0].apps.map((e) => e.appKey)).toEqual(["beta"]);
		expect(sections[1].apps.map((e) => e.appKey)).toContain("beta");
	});

	it("category filter shows only that section", () => {
		const sections = directorySections(toAppEntries(catalog(), []), { category: "Finance" });
		expect(sections.map((s) => s.id)).toEqual(["finance"]);
	});

	it("search trims, ignores case and matches the connector title", () => {
		const entries = toAppEntries([google(), connector("other", { apps: [app("x")] })], []);
		const sections = directorySections(entries, { query: "  GOOGLE " });
		expect(sections).toHaveLength(1);
		expect(sections[0]).toMatchObject({ id: "results", title: "Results" });
		expect(sections[0].apps.map((e) => e.appKey).sort()).toEqual(["drive", "gmail"]);
	});
});

describe("matchesQuery", () => {
	it("matches name and description, and everything on a blank query", () => {
		const [entry] = toAppEntries([connector("c", { apps: [app("calendar")] })], []);
		expect(matchesQuery(entry, "nothing like it")).toBe(false);
		expect(matchesQuery(entry, " desc ")).toBe(true);
		expect(matchesQuery(entry, "  ")).toBe(true);
	});
});
