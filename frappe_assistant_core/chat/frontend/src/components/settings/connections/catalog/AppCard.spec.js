import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import AppCard from "./AppCard.vue";
import { toAppEntries } from "./appDirectory";

// Catalog shapes from AR's catalog._listing (assistant_runtime agent/connectors/catalog.py) as FAC's
// list_connectors proxy returns them, apps carrying Task 1's icon/category/featured/sort_order/is_new.
const app = (app_key, app_name, extra = {}) => ({
	app_key,
	app_name,
	description: `${app_name} for your team`,
	permissions: [],
	selected_by_default: false,
	state: "available",
	...extra,
});
const google = (apps) => ({
	slug: "google-workspace",
	title: "Google Workspace",
	icon: "https://ar.example/files/google-workspace.svg",
	category: "Productivity",
	plan_allowed: true,
	plan_reason: "",
	apps,
});
const single = (slug, title, extra = {}) => ({
	slug,
	title,
	icon: null,
	category: "Developer",
	plan_allowed: true,
	plan_reason: "",
	apps: [app(slug, title)],
	...extra,
});

const entryOf = (connector, connections = []) => toAppEntries([connector], connections)[0];
const mountCard = (entry, props = {}) => mount(AppCard, { props: { entry, ...props } });

// A button's accessible name: its aria-label, else its text.
const named = (w, name) =>
	w.findAll("button").filter((b) => (b.attributes("aria-label") ?? b.text().trim()) === name);

describe("AppCard", () => {
	it("an available app offers Add", async () => {
		const entry = entryOf(google([app("gmail", "Gmail"), app("drive", "Google Drive")]));
		const w = mountCard(entry);
		const [add] = named(w, "Add Gmail");
		expect(add).toBeTruthy();
		await add.trigger("click");
		expect(w.emitted("open")).toEqual([[entry]]);

		// Featured spells the action out, and still names the app.
		const featured = mountCard(entry, { featured: true });
		const [labelled] = named(featured, "Add Gmail");
		expect(labelled.text()).toBe("Add");
	});

	it("a connected app says Connected and opens its connection", async () => {
		// AR lists the app as connected once its row exists (catalog.py _app_state).
		const connector = google([app("gmail", "Gmail", { state: "connected" }), app("drive", "Google Drive")]);
		const row = { server_name: "Gmail", connector: "google-workspace", connector_app: "gmail", status: "Active" };
		const entry = entryOf(connector, [row]);
		const w = mountCard(entry);
		expect(w.text()).toContain("Connected");
		expect(named(w, "Add Gmail")).toHaveLength(0);
		const [open] = named(w, "Gmail: Connected");
		await open.trigger("click");
		expect(w.emitted("open")[0][0]).toMatchObject({ id: "google-workspace:gmail", serverName: "Gmail" });
	});

	it("a broken sign-in says Sign in again", async () => {
		// AR marks the row Token Expired when a refresh fails (connectionStatus.needsReauth).
		const connector = single("xero", "Xero", { category: "Finance" });
		connector.apps[0].state = "connected";
		const row = { server_name: "Xero", connector: "xero", connector_app: "xero", status: "Token Expired" };
		const entry = entryOf(connector, [row]);
		const w = mountCard(entry);
		expect(w.text()).toContain("Sign in again");
		expect(w.text()).not.toContain("Connected");
		const [fix] = named(w, "Xero: Sign in again");
		await fix.trigger("click");
		expect(w.emitted("open")).toEqual([[entry]]);
	});

	it("a locked app shows its plan line and cannot be added", async () => {
		// AR's RuntimeGate payload (assistant_runtime_marketplace runtime_hooks.py, plan tier gate).
		const connector = single("stripe", "Stripe", {
			plan_allowed: false,
			plan_reason: "required_plan=Pro,current_plan=Team Basic",
		});
		const w = mountCard(entryOf(connector));
		expect(w.text()).toContain("Available on Pro");
		expect(named(w, "Add Stripe")).toHaveLength(0);
		// The panel explains the plan, so the card still opens it.
		const [details] = named(w, "Stripe: Available on Pro");
		await details.trigger("click");
		expect(w.emitted("open")).toHaveLength(1);
	});

	it("shows New and the release badge", () => {
		const connector = single("notion", "Notion", { release_label: "Beta" });
		connector.apps[0].is_new = true;
		const w = mountCard(entryOf(connector));
		expect(w.find('[data-test="new-badge"]').text()).toBe("New");
		expect(w.find('[data-test="release-badge"]').text()).toBe("Beta");

		const plain = mountCard(entryOf(single("linear", "Linear", { release_label: "GA" })));
		expect(plain.find('[data-test="new-badge"]').exists()).toBe(false);
		expect(plain.find('[data-test="release-badge"]').exists()).toBe(false);
	});

	it("names the shared sign-in for a multi-app connector", () => {
		const w = mountCard(entryOf(google([app("gmail", "Gmail"), app("drive", "Google Drive")])));
		expect(w.find('[data-test="via"]').text()).toBe("Signs in with Google Workspace");

		const alone = mountCard(entryOf(single("github", "GitHub")));
		expect(alone.find('[data-test="via"]').exists()).toBe(false);
	});

	it("AppCard shows the letter when its logo fails", async () => {
		const connector = google([
			app("gmail", "Gmail", { icon: "https://ar.example/files/gmail.svg" }),
			app("drive", "Google Drive"),
		]);
		const w = mountCard(entryOf(connector));
		const logo = () => w.find('[data-test="app-logo"]');
		expect(logo().find("img").attributes("src")).toBe("https://ar.example/files/gmail.svg");

		await logo().find("img").trigger("error");
		expect(logo().find("img").attributes("src")).toBe("https://ar.example/files/google-workspace.svg");

		await logo().find("img").trigger("error");
		expect(logo().find("img").exists()).toBe(false);
		expect(logo().find('[data-test="logo-letter"]').text()).toBe("G");
	});
});
