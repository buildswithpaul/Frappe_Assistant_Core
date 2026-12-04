import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

const beginConnectorConnect = vi.fn();
const getConnectSession = vi.fn();
const commitConnect = vi.fn();
const abandonConnect = vi.fn();

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			beginConnectorConnect: (...a) => beginConnectorConnect(...a),
			getConnectSession: (...a) => getConnectSession(...a),
			commitConnect: (...a) => commitConnect(...a),
			abandonConnect: (...a) => abandonConnect(...a),
		},
	};
	return { api, default: api };
});

import ConnectorDrawer from "./ConnectorDrawer.vue";

// A list_connectors item: AR's catalog._listing (assistant_runtime
// agent/connectors/catalog.py:75-91) through FAC's proxy (chat/api/connectors.py:32).
const google = {
	slug: "google-workspace",
	title: "Google Workspace",
	publisher: "Google",
	release_label: "Preview",
	icon: null,
	auth_mode: "platform_oauth",
	description: "<p>Mail and files.</p>",
	admin_note: "Use your work account.",
	apps: [
		{
			app_key: "gmail",
			app_name: "Gmail",
			description: "Read and draft email",
			permissions: ["Read your email", "See your email address"],
			state: "available",
			selected_by_default: true,
		},
		{
			app_key: "drive",
			app_name: "Drive",
			description: "Find and read files",
			permissions: ["Read your files", "See your email address"],
			state: "available",
			selected_by_default: true,
		},
		{ app_key: "calendar", app_name: "Calendar", description: null, permissions: [], state: "connected" },
		{ app_key: "docs", app_name: "Docs", description: null, permissions: [], state: "connected_manually" },
		{
			app_key: "sheets",
			app_name: "Sheets",
			description: "Read and update spreadsheets",
			permissions: ["Read your spreadsheets"],
			state: "available",
			selected_by_default: false,
		},
	],
};

const notion = {
	slug: "notion",
	title: "Notion",
	publisher: "Notion Labs",
	auth_mode: "user_key",
	key_help: "Settings → Integrations → New token.",
	apps: [
		{
			app_key: "pages",
			app_name: "Pages",
			description: "Pages and databases",
			permissions: [],
			state: "available",
			selected_by_default: true,
		},
	],
};

// AR connect._app_entry (assistant_runtime agent/connectors/connect.py:473-483) via get_connect_session.
const sessionApp = (app_key, app_name, granted, tool_count) => ({
	app_key,
	app_name,
	granted,
	missing_scopes: granted ? [] : ["https://www.googleapis.com/auth/drive.readonly"],
	tool_count,
});

const mountDrawer = (props) => mount(ConnectorDrawer, { props, attachTo: document.body });
const allowLines = (w) => w.findAll('[data-test="allow-line"]').map((li) => li.text());
const step = (w, key) => w.find(`[data-test="stepper"] [data-step="${key}"]`).attributes("data-state");
// The apps whose boxes are ticked, by app key, in listing order.
const tickedApps = (w) =>
	w
		.findAll('[data-test="app-picker"] input[type="checkbox"]')
		.filter((box) => box.element.checked)
		.map((box) => box.element.closest('label[data-test^="app-"]').dataset.test.slice("app-".length));
// AR serves each icon as a full https URL on its host (FAC chat/api/connectors.py).
const withIcons = (connector) => ({
	...connector,
	icon: "https://ar.example/files/workspace.png",
	apps: connector.apps.map((app) => ({ ...app, icon: `https://ar.example/files/${app.app_key}.png` })),
});

describe("ConnectorDrawer", () => {
	let assign;

	beforeEach(() => {
		beginConnectorConnect.mockReset();
		getConnectSession.mockReset();
		commitConnect.mockReset();
		abandonConnect.mockReset().mockResolvedValue({});
		assign = vi.fn();
		vi.stubGlobal("location", { ...window.location, assign });
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		document.body.innerHTML = "";
	});

	it("heads the drawer with logo, title, publisher and release badge", () => {
		const w = mountDrawer({ connector: google });
		const header = w.find('[data-test="drawer-header"]');
		expect(header.find('[data-test="logo-letter"]').text()).toBe("G");
		expect(header.find('[data-test="drawer-title"]').text()).toBe("Google Workspace");
		expect(header.find('[data-test="drawer-publisher"]').text()).toBe("Google");
		expect(header.find('[data-test="release-badge"]').text()).toBe("Preview");
		const labelledby = w.find('[role="dialog"]').attributes("aria-labelledby");
		expect(document.getElementById(labelledby).textContent).toBe("Google Workspace");
	});

	it("shows the admin note", () => {
		const w = mountDrawer({ connector: google });
		expect(w.find('[data-test="admin-note"]').text()).toBe("Use your work account.");
	});

	it("strips script and event handlers from the platform description", () => {
		const w = mountDrawer({
			connector: {
				...google,
				description: '<p>Hi</p><img src="x" onerror="alert(1)"><script>alert(2)</script>',
			},
		});
		const html = w.find('[data-test="description"]').html();
		expect(html).toContain("<p>Hi</p>");
		expect(html).not.toContain("onerror");
		expect(html).not.toContain("<script");
		expect(html).not.toContain("<img");
	});

	it("strips styles and form controls from the description", () => {
		const w = mountDrawer({
			connector: {
				...google,
				description:
					'<style>body{display:none}</style><p style="position:fixed">Hi</p>' +
					'<form action="https://evil.example"><input type="password"><button>Go</button></form>',
			},
		});
		const html = w.find('[data-test="description"]').html();
		expect(html).toContain("Hi");
		for (const banned of ["<style", "style=", "position:fixed", "<form", "<input", "<button"]) {
			expect(html).not.toContain(banned);
		}
	});

	it("lists each app with its one-line description", () => {
		const w = mountDrawer({ connector: google });
		expect(w.find('[data-test="app-gmail"] [data-test="app-description"]').text()).toBe("Read and draft email");
		expect(w.find('[data-test="app-calendar"] [data-test="app-description"]').exists()).toBe(false);
	});

	it("ticks and locks connected and manually added apps", () => {
		const w = mountDrawer({ connector: google });
		const calendar = w.find('[data-test="app-calendar"]');
		const docs = w.find('[data-test="app-docs"]');
		expect(calendar.find("input").element.checked).toBe(true);
		expect(calendar.find("input").attributes("disabled")).toBeDefined();
		expect(docs.find("input").element.checked).toBe(true);
		expect(docs.find("input").attributes("disabled")).toBeDefined();
		expect(docs.find('[data-test="app-state"]').text()).toBe("Connected (added manually)");
	});

	it("lists what the ticked apps ask for once each, and follows the boxes", async () => {
		const w = mountDrawer({ connector: google });
		expect(w.find('[data-test="allow-list"] h3').text()).toBe("Google will ask you to allow");
		expect(allowLines(w)).toEqual(["Read your email", "See your email address", "Read your files"]);

		await w.find('[data-test="app-gmail"] input').setValue(false);
		expect(allowLines(w)).toEqual(["Read your files", "See your email address"]);

		await w.find('[data-test="app-drive"] input').setValue(false);
		expect(w.find('[data-test="allow-list"]').exists()).toBe(false);
	});

	it("hides the allow list for an AR without app permissions", () => {
		// An AR before the app fields: apps carry only key, name, default and state.
		const bare = {
			...notion,
			apps: [{ app_key: "pages", app_name: "Pages", selected_by_default: true, state: "available" }],
		};
		const w = mountDrawer({ connector: bare });
		expect(w.find('[data-test="allow-list"]').exists()).toBe(false);
		expect(w.find('[data-test="app-description"]').exists()).toBe(false);
	});

	it("signs in to an OAuth connector by leaving for its authorize URL", async () => {
		beginConnectorConnect.mockResolvedValue({
			handle: "h-1",
			authorize_url: "https://accounts.google.com/o/oauth2/auth?x=1",
		});
		const w = mountDrawer({ connector: google });
		const button = w.find('[data-test="continue"]');
		expect(button.text()).toBe("Continue with Google");
		await button.trigger("click");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledWith("google-workspace", ["gmail", "drive"], null);
		expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?x=1");
		expect(w.find('[data-test="away"]').exists()).toBe(true);
	});

	it("refuses an authorize URL that is not https", async () => {
		for (const url of ["javascript:alert(1)", "http://accounts.google.com/o/oauth2/auth"]) {
			beginConnectorConnect.mockResolvedValue({ handle: "h-1", authorize_url: url });
			const w = mountDrawer({ connector: google });
			await w.find('[data-test="continue"]').trigger("click");
			await flushPromises();
			expect(assign).not.toHaveBeenCalled();
			expect(w.find('[data-test="error"]').text()).toBe("That sign-in link isn't a secure address.");
			w.unmount();
		}
	});

	it("tests a key and goes straight to review without a redirect", async () => {
		// AR's user_key begin marks the session Authorized and returns no authorize URL.
		beginConnectorConnect.mockResolvedValue({ handle: "h-2", authorize_url: null });
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "notion",
			apps: [sessionApp("pages", "Pages", true, 7)],
		});
		const w = mountDrawer({ connector: notion });
		expect(w.find('[data-test="continue"]').exists()).toBe(false);
		expect(w.find('[data-test="key-help"]').text()).toBe(notion.key_help);
		expect(w.find('[data-test="test-and-add"]').text()).toBe("Test and add");
		await w.find('[data-test="api-key"]').setValue(" secret ");
		await w.find('[data-test="key-step"]').trigger("submit");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledWith("notion", ["pages"], "secret");
		expect(assign).not.toHaveBeenCalled();
		expect(getConnectSession).toHaveBeenCalledWith("h-2");
		expect(w.find('[data-test="context-cost"]').text()).toBe("Adds 7 tools to every conversation.");
		expect(w.html()).not.toContain("secret");
	});

	it("Test and add hands focus to Review's lead, and Escape and Tab still work", async () => {
		beginConnectorConnect.mockResolvedValue({ handle: "h-2", authorize_url: null });
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "notion",
			apps: [sessionApp("pages", "Pages", true, 7)],
		});
		const w = mountDrawer({ connector: notion });
		await w.find('[data-test="api-key"]').setValue("secret");
		w.find('[data-test="test-and-add"]').element.focus();
		await w.find('[data-test="key-step"]').trigger("submit");
		await flushPromises();
		// The focused button went with the key step; Review's lead says what happened instead of <body>.
		expect(w.find('[data-test="review-step"]').exists()).toBe(true);
		expect(document.activeElement.textContent).toBe(
			"Notion Labs granted what these apps need. Add them and FAC can use them in your next conversation."
		);

		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
		expect(w.find('[role="dialog"]').element.contains(document.activeElement)).toBe(true);

		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(abandonConnect).toHaveBeenCalledWith("h-2");
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("Try again after a failed sign-in hands focus to the panel's title, and Escape still works", async () => {
		getConnectSession.mockResolvedValue({ status: "Failed", error_message: "Access was denied." });
		const w = mountDrawer({ connector: google, handle: "h-4" });
		await flushPromises();
		const retry = w.find('[data-test="try-again"]');
		retry.element.focus();
		await retry.trigger("click");
		await flushPromises();
		expect(document.activeElement).toBe(w.find('[data-test="drawer-title"]').element);
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("shows a refused start in the alert, and Continue still works", async () => {
		beginConnectorConnect.mockRejectedValueOnce(new Error("Connector is disabled."));
		const w = mountDrawer({ connector: google });
		await w.find('[data-test="continue"]').trigger("click");
		await flushPromises();
		expect(w.find('[role="alert"]').text()).toBe("Connector is disabled.");
		expect(w.find('[data-test="try-again"]').exists()).toBe(true);
		const button = w.find('[data-test="continue"]');
		expect(button.attributes("disabled")).toBeUndefined();

		beginConnectorConnect.mockResolvedValueOnce({ handle: "h-1", authorize_url: "https://accounts.google.com/a" });
		await button.trigger("click");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledTimes(2);
		expect(assign).toHaveBeenCalledWith("https://accounts.google.com/a");
	});

	it("starts one sign-in however fast the key is submitted", async () => {
		beginConnectorConnect.mockReturnValue(new Promise(() => {}));
		const w = mountDrawer({ connector: notion });
		await w.find('[data-test="api-key"]').setValue("secret");
		const form = w.find('[data-test="key-step"]');
		form.trigger("submit");
		form.trigger("submit");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledTimes(1);
	});

	it("closed while the sign-in is starting: no redirect, and the new session is dropped", async () => {
		let resolveBegin;
		beginConnectorConnect.mockReturnValue(new Promise((resolve) => (resolveBegin = resolve)));
		const w = mountDrawer({ connector: google });
		await w.find('[data-test="continue"]').trigger("click");
		await w.find('[data-test="close"]').trigger("click");
		expect(w.emitted("close")).toHaveLength(1);
		resolveBegin({ handle: "h-late", authorize_url: "https://accounts.google.com/o/oauth2/auth" });
		await flushPromises();
		expect(assign).not.toHaveBeenCalled();
		expect(abandonConnect).toHaveBeenCalledWith("h-late");
	});

	it("closed while adding: the session is not abandoned under the commit", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5)],
		});
		let resolveCommit;
		commitConnect.mockReturnValue(new Promise((resolve) => (resolveCommit = resolve)));
		const w = mountDrawer({ connector: google, handle: "h-10" });
		await flushPromises();
		await w.find('[data-test="add"]').trigger("click");
		await w.find('[data-test="close"]').trigger("click");
		resolveCommit({ mcp_server_names: ["Gmail"] });
		await flushPromises();
		expect(abandonConnect).not.toHaveBeenCalled();
	});

	it("says the catalog is not available on an older AR", async () => {
		beginConnectorConnect.mockResolvedValue({ supported: false });
		const w = mountDrawer({ connector: google });
		await w.find('[data-test="continue"]').trigger("click");
		await flushPromises();
		expect(w.find('[data-test="unsupported"]').exists()).toBe(true);
	});

	it("resumes at review: granted apps with tool counts, refused ones in plain words, then adds", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5), sessionApp("drive", "Drive", false, 0)],
		});
		commitConnect.mockResolvedValue({ mcp_server_names: ["Gmail"] });
		const w = mountDrawer({ connector: google, handle: "h-3" });
		await flushPromises();
		expect(w.find('[data-test="review-gmail"]').text()).toContain("5 tools");
		const refused = w.find('[data-test="review-drive"] [data-test="not-granted"]').text();
		expect(refused).toBe("Google didn't grant all the access this app needs");
		// Raw scope URLs stay out of the drawer.
		expect(w.html()).not.toContain("googleapis.com");
		expect(w.find('[data-test="app-picker"]').exists()).toBe(false);
		expect(w.find('[data-test="context-cost"]').text()).toBe("Adds 5 tools to every conversation.");
		await w.find('[data-test="add"]').trigger("click");
		await flushPromises();
		expect(commitConnect).toHaveBeenCalledWith("h-3", "Google Workspace");
		expect(w.emitted("added")[0]).toEqual([["Gmail"]]);
	});

	it("names the connector when a resumed one has no publisher", async () => {
		// useConnectionsPage's slug-only connector, for a slug the catalog no longer lists.
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "acme",
			apps: [sessionApp("a", "A", true, 1), sessionApp("b", "B", false, 0)],
		});
		const w = mountDrawer({ connector: { slug: "acme", title: "acme", apps: [] }, handle: "h-7" });
		await flushPromises();
		expect(w.find('[data-test="not-granted"]').text()).toBe("acme didn't grant all the access this app needs");
	});

	it("an already committed sign-in still reports the addition", async () => {
		// The user finished in another tab, then opened the ?connect= link again.
		getConnectSession.mockResolvedValue({ status: "Committed", connector: "google-workspace" });
		const w = mountDrawer({ connector: google, handle: "h-5" });
		await flushPromises();
		expect(w.find('[data-test="added"]').exists()).toBe(true);
		expect(w.emitted("added")).toHaveLength(1);
	});

	it("a resume that cannot read the session leaves no Loading text", async () => {
		getConnectSession.mockRejectedValue(new Error("Connection attempt not found"));
		const w = mountDrawer({ connector: google, handle: "h-6" });
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toBe("Connection attempt not found");
		expect(w.text()).not.toContain("Loading…");
	});

	it("shows a failed sign-in inline with Try again, which drops the session", async () => {
		getConnectSession.mockResolvedValue({ status: "Failed", error_message: "Access was denied." });
		const w = mountDrawer({ connector: google, handle: "h-4" });
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toBe("Access was denied.");
		expect(w.text()).not.toContain("Loading…");
		await w.find('[data-test="try-again"]').trigger("click");
		expect(abandonConnect).toHaveBeenCalledWith("h-4");
		expect(w.find('[data-test="continue"]').exists()).toBe(true);
	});

	it("Escape abandons an uncommitted session and closes", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5)],
		});
		const w = mountDrawer({ connector: google, handle: "h-8" });
		await flushPromises();
		await w.find('[role="dialog"]').trigger("keydown", { key: "Escape" });
		expect(abandonConnect).toHaveBeenCalledWith("h-8");
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("closing after the addition leaves the committed session alone", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5)],
		});
		commitConnect.mockResolvedValue({ mcp_server_names: ["Gmail"] });
		const w = mountDrawer({ connector: google, handle: "h-9" });
		await flushPromises();
		await w.find('[data-test="add"]').trigger("click");
		await flushPromises();
		await w.find('[data-test="close"]').trigger("click");
		expect(abandonConnect).not.toHaveBeenCalled();
		expect(w.emitted("close")).toHaveLength(1);
	});

	it("a resumed connector missing from the catalog does not claim every app is connected", async () => {
		// useConnectionsPage's slug-only connector (apps: []) after a ?connect= resume fails.
		getConnectSession.mockResolvedValue({ status: "Failed", error_message: "Access was denied." });
		const w = mountDrawer({ connector: { slug: "acme", title: "acme", apps: [] }, handle: "h-10" });
		await flushPromises();
		await w.find('[data-test="try-again"]').trigger("click");
		expect(w.find('[data-test="all-connected"]').exists()).toBe(false);
		expect(w.find('[data-test="no-apps"]').exists()).toBe(true);
		expect(w.find('[data-test="continue"]').exists()).toBe(false);
	});

	it("a connector with every app connected says so and offers no button", () => {
		// AR lists each app's state; a connector with nothing left to add still opens its drawer.
		const allIn = (connector) => ({
			...connector,
			apps: connector.apps.map((app) => ({ ...app, state: "connected" })),
		});
		const w = mountDrawer({ connector: allIn(google) });
		expect(w.find('[data-test="all-connected"]').text()).toBe("All Google Workspace apps are connected.");
		expect(w.find('[data-test="continue"]').exists()).toBe(false);
		const key = mountDrawer({ connector: allIn(notion) });
		expect(key.find('[data-test="all-connected"]').exists()).toBe(true);
		expect(key.find('[data-test="key-step"]').exists()).toBe(false);
		expect(key.find('[data-test="continue"]').exists()).toBe(false);
	});

	it("replaced without a close, it abandons its uncommitted session once", async () => {
		// ConnectionsSettings keys the drawer by handle, so a resumed sign-in unmounts
		// an open drawer without requestClose (ConnectionsSettings.vue drawer :key).
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5)],
		});
		const w = mountDrawer({ connector: google, handle: "h-11" });
		await flushPromises();
		w.unmount();
		expect(abandonConnect).toHaveBeenCalledTimes(1);
		expect(abandonConnect).toHaveBeenCalledWith("h-11");
	});

	it("closed and then unmounted, it abandons the session only once", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [sessionApp("gmail", "Gmail", true, 5)],
		});
		const w = mountDrawer({ connector: google, handle: "h-12" });
		await flushPromises();
		await w.find('[data-test="close"]').trigger("click");
		w.unmount();
		expect(abandonConnect).toHaveBeenCalledTimes(1);
	});

	it("unmounted after the addition, it leaves the committed session alone", async () => {
		getConnectSession.mockResolvedValue({ status: "Committed", connector: "google-workspace" });
		const w = mountDrawer({ connector: google, handle: "h-13" });
		await flushPromises();
		w.unmount();
		expect(abandonConnect).not.toHaveBeenCalled();
	});

	describe("adding an app in steps", () => {
		it("opened from a card, only that app starts ticked", async () => {
			beginConnectorConnect.mockResolvedValue({ handle: "h-1", authorize_url: "https://accounts.google.com/a" });
			const w = mountDrawer({ connector: google, chosenAppKey: "sheets" });
			expect(w.find('[data-test="drawer-title"]').text()).toBe("Sheets");
			expect(w.find('[data-test="drawer-via"]').text()).toBe("Signs in with Google Workspace");
			// The operator's defaults (Gmail, Drive) stay unticked: Sheets alone asks for its scopes.
			expect(tickedApps(w)).toEqual(["calendar", "docs", "sheets"]);
			await w.find('[data-test="continue"]').trigger("click");
			await flushPromises();
			expect(beginConnectorConnect).toHaveBeenCalledWith("google-workspace", ["sheets"], null);
		});

		it("opened from a group header, the operator's defaults start ticked", () => {
			// A group header's Add an app passes no app; neither does a resumed sign-in.
			const w = mountDrawer({ connector: google });
			expect(tickedApps(w)).toEqual(["gmail", "drive", "calendar", "docs"]);
			expect(w.find('[data-test="drawer-title"]').text()).toBe("Google Workspace");
			// A card of an app already connected has nothing of its own to tick.
			const connected = mountDrawer({ connector: google, chosenAppKey: "calendar" });
			expect(tickedApps(connected)).toEqual(["gmail", "drive", "calendar", "docs"]);
		});

		it("connected apps are ticked, locked and say Connected", () => {
			const w = mountDrawer({ connector: withIcons(google), chosenAppKey: "sheets" });
			const calendar = w.find('[data-test="app-calendar"]');
			expect(calendar.find("input").element.checked).toBe(true);
			expect(calendar.find("input").attributes("disabled")).toBeDefined();
			expect(calendar.find('[data-test="app-state"]').text()).toBe("Connected");
			expect(calendar.find('[data-test="logo-image"]').attributes("src")).toBe("https://ar.example/files/calendar.png");
			expect(w.find('[data-test="app-sheets"] [data-test="app-state"]').exists()).toBe(false);
		});

		it("allow lines follow the ticks", async () => {
			const w = mountDrawer({ connector: google, chosenAppKey: "sheets" });
			expect(w.find('[data-test="allow-list"] h3').text()).toBe("Google will ask you to allow");
			expect(allowLines(w)).toEqual(["Read your spreadsheets"]);
			await w.find('[data-test="app-gmail"] input').setValue(true);
			expect(allowLines(w)).toEqual(["Read your email", "See your email address", "Read your spreadsheets"]);
			await w.find('[data-test="app-sheets"] input').setValue(false);
			expect(allowLines(w)).toEqual(["Read your email", "See your email address"]);
		});

		it("choose shows no tool count", () => {
			// AR counts an app's tools only after sign-in, so the count waits for Review.
			const w = mountDrawer({ connector: google, chosenAppKey: "sheets" });
			expect(step(w, "choose")).toBe("current");
			// text() joins the nodes without spaces, so look for the shape of a count, not a word.
			expect(w.find('[data-test="drawer"]').text()).not.toMatch(/\d+\s*tools?/i);
			expect(w.find('[data-test="context-cost"]').exists()).toBe(false);
		});

		it("an API-key connector asks for the key on choose", async () => {
			// AR's user_key begin marks the session Authorized and returns no authorize URL.
			beginConnectorConnect.mockResolvedValue({ handle: "h-2", authorize_url: null });
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "notion",
				apps: [sessionApp("pages", "Pages", true, 7)],
			});
			const w = mountDrawer({ connector: notion, chosenAppKey: "pages" });
			expect(step(w, "choose")).toBe("current");
			expect(w.find('[data-test="choose-step"] [data-test="api-key"]').attributes("type")).toBe("password");
			expect(w.find('[data-test="continue"]').exists()).toBe(false);
			const testAndAdd = w.find('[data-test="test-and-add"]');
			expect(testAndAdd.attributes("disabled")).toBeDefined();
			await w.find('[data-test="api-key"]').setValue("secret");
			expect(testAndAdd.attributes("disabled")).toBeUndefined();
			await testAndAdd.trigger("click");
			await flushPromises();
			expect(beginConnectorConnect).toHaveBeenCalledWith("notion", ["pages"], "secret");
			expect(step(w, "review")).toBe("current");
		});

		it("review lists granted apps with logos and the tool count", async () => {
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [
					sessionApp("gmail", "Gmail", true, 5),
					sessionApp("sheets", "Sheets", true, 4),
					sessionApp("drive", "Drive", false, 0),
				],
			});
			const w = mountDrawer({ connector: withIcons(google), handle: "h-review" });
			await flushPromises();
			expect(step(w, "choose")).toBe("done");
			expect(step(w, "away")).toBe("done");
			expect(step(w, "review")).toBe("current");
			const gmail = w.find('[data-test="review-gmail"]');
			expect(gmail.find('[data-test="logo-image"]').attributes("src")).toBe("https://ar.example/files/gmail.png");
			expect(gmail.text()).toContain("5 tools");
			expect(gmail.find('[data-test="granted"]').text()).toBe("Granted");
			expect(w.find('[data-test="review-drive"] [data-test="granted"]').exists()).toBe(false);
			expect(w.find('[data-test="context-cost"]').text()).toBe("Adds 9 tools to every conversation.");
			expect(w.find('[data-test="add"]').text()).toBe("Add to FAC");
		});

		it("done shows the example question and Start a conversation", async () => {
			// Back from the vendor: useConnectionsPage reopens the panel on the handle, with no app chosen.
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [sessionApp("sheets", "Sheets", true, 4), sessionApp("drive", "Drive", false, 0)],
			});
			commitConnect.mockResolvedValue({ mcp_server_names: ["Sheets"] });
			const w = mountDrawer({ connector: google, handle: "h-done" });
			await flushPromises();
			await w.find('[data-test="add"]').trigger("click");
			await flushPromises();
			const done = w.find('[data-test="added"]');
			expect(done.find("h3").text()).toBe("Sheets is connected");
			expect(done.find('[data-test="try-asking"]').text()).toBe("Add this week's orders to the sales sheet");
			for (const key of ["choose", "away", "review"]) expect(step(w, key)).toBe("done");
			await w.find('[data-test="start-chat"]').trigger("click");
			expect(w.emitted("start-chat")).toEqual([["Add this week's orders to the sales sheet"]]);
			await w.find('[data-test="done"]').trigger("click");
			expect(w.emitted("close")).toHaveLength(1);
			expect(abandonConnect).not.toHaveBeenCalled();
		});

		it("Done keeps the stepper once the catalog reload marks the added app connected", async () => {
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [sessionApp("sheets", "Sheets", true, 4)],
			});
			commitConnect.mockResolvedValue({ mcp_server_names: ["Sheets"] });
			const only = { ...google, apps: google.apps.filter((app) => app.app_key === "sheets") };
			const w = mountDrawer({ connector: only, handle: "h-stepper-done" });
			await flushPromises();
			await w.find('[data-test="add"]').trigger("click");
			await flushPromises();
			// Production: onConnectorAdded reloads the catalog while Done shows, and panelConnector
			// then hands the drawer the connector with its last app connected.
			await w.setProps({ connector: { ...only, apps: only.apps.map((app) => ({ ...app, state: "connected" })) } });
			expect(w.find('[data-test="added"]').exists()).toBe(true);
			expect(w.find('[data-test="stepper"]').exists()).toBe(true);
		});

		it("a resumed sign-in keeps the stepper while the catalog has not arrived", () => {
			getConnectSession.mockReturnValue(new Promise(() => {}));
			// Production: ?connect= opens the panel on the slug alone (routeConnectHandle).
			const w = mountDrawer({ connector: { slug: "google-workspace", title: "google-workspace", apps: [] }, handle: "h-stepper-slug" });
			expect(w.find('[data-test="stepper"]').exists()).toBe(true);
		});

		it("a locked connector explains the plan and offers no Continue", () => {
			// AR lists a connector the plan excludes with plan_allowed false (RuntimeGate), and its
			// card still opens the panel (useConnectionsPage openApp).
			const lockedGoogle = {
				...google,
				plan_allowed: false,
				plan_reason: "required_plan=Enterprise,current_plan=Team Basic",
			};
			const w = mountDrawer({ connector: lockedGoogle, chosenAppKey: "sheets" });
			const locked = w.find('[data-test="locked"]');
			expect(locked.text()).toContain("Available on Enterprise");
			expect(locked.text()).toContain("Sheets needs the Enterprise plan.");
			expect(w.find('[data-test="continue"]').exists()).toBe(false);
			expect(w.find('[data-test="app-picker"]').exists()).toBe(false);
			expect(w.find('[data-test="allow-list"]').exists()).toBe(false);

			// There is no way forward to number, so the stepper is not drawn.
			expect(w.find('[data-test="stepper"]').exists()).toBe(false);

			const key = mountDrawer({ connector: { ...notion, plan_allowed: false, plan_reason: "" } });
			expect(key.find('[data-test="locked"]').text()).toContain("Not on your plan");
			expect(key.find('[data-test="key-step"]').exists()).toBe(false);
			expect(key.find('[data-test="test-and-add"]').exists()).toBe(false);
		});

		it("the stepper names the vendor, and a resumed sign-in waits on that step", async () => {
			getConnectSession.mockReturnValue(new Promise(() => {}));
			const w = mountDrawer({ connector: google, handle: "h-wait" });
			await flushPromises();
			const labels = w.findAll('[data-test="stepper"] [data-step]').map((li) => li.find(".panel-stepper__label").text());
			expect(labels).toEqual(["Choose", "Sign in with Google", "Review"]);
			expect(step(w, "away")).toBe("current");
		});

		it("Back on the sign-in step stays on the page and returns to Choose", async () => {
			const stop = vi.fn();
			vi.stubGlobal("stop", stop);
			beginConnectorConnect.mockResolvedValue({ handle: "h-back", authorize_url: "https://accounts.google.com/a" });
			const w = mountDrawer({ connector: google, chosenAppKey: "sheets" });
			await w.find('[data-test="continue"]').trigger("click");
			await flushPromises();
			expect(step(w, "away")).toBe("current");
			await w.find('[data-test="back"]').trigger("click");
			// The vendor's page has not loaded yet while Back is on screen: stopping keeps the user here.
			expect(stop).toHaveBeenCalled();
			expect(abandonConnect).toHaveBeenCalledWith("h-back");
			expect(step(w, "choose")).toBe("current");
			expect(tickedApps(w)).toContain("sheets");
		});
	});

	// A step change unmounts the footer button that was pressed. Without a focus move, focus falls to
	// <body> and a screen reader says nothing about the new step.
	describe("focus follows the step", () => {
		const opened = [];
		const open = (props) => {
			const w = mountDrawer(props);
			opened.push(w);
			return w;
		};
		// As a user does: the button holds focus when it is pressed.
		const press = async (w, testId) => {
			const button = w.find(`[data-test="${testId}"]`);
			button.element.focus();
			await button.trigger("click");
			await flushPromises();
		};
		const title = (w) => w.find('[data-test="drawer-title"]').element;

		afterEach(() => opened.splice(0).forEach((w) => w.unmount()));

		it("first open leaves focus on the panel, where DrawerShell put it", async () => {
			const w = open({ connector: google, chosenAppKey: "sheets" });
			await flushPromises();
			expect(document.activeElement).toBe(w.find('[role="dialog"]').element);
		});

		it("a sign-in's return opens on Review with focus still on the panel, not a ring round its lead", async () => {
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [sessionApp("sheets", "Sheets", true, 4)],
			});
			// Production: AR's callback returns to ?connect=<handle>, so the panel mounts in `loading`
			// and reads the session; no button is pressed, so nothing is unmounted under focus.
			const w = open({ connector: google, handle: "h-focus-resume" });
			await flushPromises();
			expect(w.find('[data-test="review-step"]').exists()).toBe(true);
			expect(document.activeElement).toBe(w.find('[role="dialog"]').element);
		});

		it("Add to FAC hands focus to the Done heading", async () => {
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [sessionApp("sheets", "Sheets", true, 4)],
			});
			commitConnect.mockResolvedValue({ mcp_server_names: ["Sheets"] });
			// Back from the vendor: the ?connect= handle reopens the panel at Review.
			const w = open({ connector: google, handle: "h-focus-done" });
			await flushPromises();
			await press(w, "add");
			expect(document.activeElement).toBe(w.find('[data-test="added"] h3').element);
			expect(document.activeElement.textContent).toBe("Sheets is connected");
		});

		it("Continue hands focus to the sign-in step, and Back to the panel's title on Choose", async () => {
			vi.stubGlobal("stop", vi.fn());
			beginConnectorConnect.mockResolvedValue({ handle: "h-focus-back", authorize_url: "https://accounts.google.com/a" });
			const w = open({ connector: google, chosenAppKey: "sheets" });
			await press(w, "continue");
			expect(document.activeElement).toBe(w.find('[data-test="away"]').element);
			await press(w, "back");
			expect(document.activeElement).toBe(title(w));
		});

		it("Continue on an older AR hands focus to the message that says so", async () => {
			beginConnectorConnect.mockResolvedValue({ supported: false });
			const w = open({ connector: google });
			await press(w, "continue");
			expect(document.activeElement).toBe(w.find('[data-test="unsupported"]').element);
		});

		it("Try again hands focus to the panel's title, though the step stays Choose", async () => {
			beginConnectorConnect.mockRejectedValueOnce(new Error("Connector is disabled."));
			const w = open({ connector: google, chosenAppKey: "sheets" });
			await press(w, "continue");
			expect(step(w, "choose")).toBe("current");
			await press(w, "try-again");
			expect(document.activeElement).toBe(title(w));
		});

		it("a failed resume leaves focus alone: its alert speaks", async () => {
			getConnectSession.mockResolvedValue({ status: "Failed", error_message: "Access was denied." });
			const w = open({ connector: google, handle: "h-focus-failed" });
			await flushPromises();
			expect(w.find('[role="alert"]').exists()).toBe(true);
			expect(document.activeElement).toBe(w.find('[role="dialog"]').element);
		});

		it("closed while adding, a commit that lands later leaves focus where the page put it", async () => {
			getConnectSession.mockResolvedValue({
				status: "Authorized",
				connector: "google-workspace",
				apps: [sessionApp("gmail", "Gmail", true, 5)],
			});
			let resolveCommit;
			commitConnect.mockReturnValue(new Promise((resolve) => (resolveCommit = resolve)));
			const w = open({ connector: google, handle: "h-focus-closed" });
			await flushPromises();
			await w.find('[data-test="add"]').trigger("click");
			await w.find('[data-test="close"]').trigger("click");
			// useConnectionsPage.closeAddPanel hands focus back to the card that opened the panel.
			const card = document.body.appendChild(document.createElement("button"));
			card.focus();
			resolveCommit({ mcp_server_names: ["Gmail"] });
			await flushPromises();
			expect(document.activeElement).toBe(card);
		});
	});

	describe("layout", () => {
		const width = window.innerWidth;
		afterEach(() => {
			window.innerWidth = width;
		});

		it("is a bottom sheet at 390 px", async () => {
			window.innerWidth = 390;
			const w = mountDrawer({ connector: google });
			await flushPromises();
			expect(w.find('[data-test="drawer"]').attributes("data-layout")).toBe("sheet");
		});

		it("is a side drawer at 1280 px", async () => {
			window.innerWidth = 1280;
			const w = mountDrawer({ connector: google });
			await flushPromises();
			expect(w.find('[data-test="drawer"]').attributes("data-layout")).toBe("side");
		});
	});
});
