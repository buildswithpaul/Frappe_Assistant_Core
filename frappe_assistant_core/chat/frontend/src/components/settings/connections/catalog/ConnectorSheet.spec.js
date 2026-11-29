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

import ConnectorSheet from "./ConnectorSheet.vue";

const google = {
	slug: "google-workspace",
	title: "Google Workspace",
	publisher: "Google",
	auth_mode: "platform_oauth",
	description: "<p>Mail and files.</p>",
	apps: [
		{ app_key: "gmail", app_name: "Gmail", state: "available", selected_by_default: true },
		{ app_key: "drive", app_name: "Drive", state: "available", selected_by_default: true },
		{ app_key: "calendar", app_name: "Calendar", state: "connected" },
		{ app_key: "docs", app_name: "Docs", state: "connected_manually" },
	],
};

const notion = {
	slug: "notion",
	title: "Notion",
	auth_mode: "user_key",
	key_help: "Settings → Integrations → New token.",
	apps: [{ app_key: "pages", app_name: "Pages", state: "available", selected_by_default: true }],
};

const authorizedSession = {
	status: "Authorized",
	connector: "notion",
	apps: [{ app_key: "pages", app_name: "Pages", granted: true, missing_scopes: [], tool_count: 7 }],
};

const mountSheet = (props) => mount(ConnectorSheet, { props, attachTo: document.body });

describe("ConnectorSheet", () => {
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

	it("strips script and event handlers from the platform description", () => {
		const w = mountSheet({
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

	it("ticks and locks connected and manually added apps", () => {
		const w = mountSheet({ connector: google });
		const calendar = w.find('[data-test="app-calendar"]');
		const docs = w.find('[data-test="app-docs"]');
		expect(calendar.find("input").element.checked).toBe(true);
		expect(calendar.find("input").attributes("disabled")).toBeDefined();
		expect(docs.find("input").element.checked).toBe(true);
		expect(docs.find("input").attributes("disabled")).toBeDefined();
		expect(docs.find('[data-test="app-state"]').text()).toBe("Connected (added manually)");
	});

	it("signs in to an OAuth connector by leaving for its authorize URL", async () => {
		beginConnectorConnect.mockResolvedValue({
			handle: "h-1",
			authorize_url: "https://accounts.google.com/o/oauth2/auth?x=1",
		});
		const w = mountSheet({ connector: google });
		const button = w.find('[data-test="continue"]');
		expect(button.text()).toBe("Continue with Google");
		await button.trigger("click");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledWith("google-workspace", ["gmail", "drive"], null);
		expect(assign).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?x=1");
	});

	it("refuses an authorize URL that is not https", async () => {
		beginConnectorConnect.mockResolvedValue({ handle: "h-1", authorize_url: "javascript:alert(1)" });
		const w = mountSheet({ connector: google });
		await w.find('[data-test="continue"]').trigger("click");
		await flushPromises();
		expect(assign).not.toHaveBeenCalled();
		expect(w.find('[data-test="error"]').exists()).toBe(true);
	});

	it("tests a key and goes straight to review without a redirect", async () => {
		// AR's user_key begin marks the session Authorized and returns no authorize URL.
		beginConnectorConnect.mockResolvedValue({ handle: "h-2", authorize_url: null });
		getConnectSession.mockResolvedValue(authorizedSession);
		const w = mountSheet({ connector: notion });
		expect(w.find('[data-test="key-help"]').text()).toBe(notion.key_help);
		await w.find('[data-test="api-key"]').setValue(" secret ");
		await w.find('[data-test="key-step"]').trigger("submit");
		await flushPromises();
		expect(beginConnectorConnect).toHaveBeenCalledWith("notion", ["pages"], "secret");
		expect(assign).not.toHaveBeenCalled();
		expect(getConnectSession).toHaveBeenCalledWith("h-2");
		expect(w.find('[data-test="context-cost"]').text()).toBe("Adds 7 tools to every conversation.");
	});

	it("says the catalog is not available on an older AR", async () => {
		beginConnectorConnect.mockResolvedValue({ supported: false });
		const w = mountSheet({ connector: google });
		await w.find('[data-test="continue"]').trigger("click");
		await flushPromises();
		expect(w.find('[data-test="unsupported"]').exists()).toBe(true);
	});

	it("resumes at review, shows refused apps with their scopes, and commits", async () => {
		getConnectSession.mockResolvedValue({
			status: "Authorized",
			connector: "google-workspace",
			apps: [
				{ app_key: "gmail", app_name: "Gmail", granted: true, missing_scopes: [], tool_count: 5 },
				{
					app_key: "drive",
					app_name: "Drive",
					granted: false,
					missing_scopes: ["drive.readonly"],
					tool_count: 0,
				},
			],
		});
		commitConnect.mockResolvedValue({ mcp_server_names: ["Gmail"] });
		const w = mountSheet({ connector: google, handle: "h-3" });
		await flushPromises();
		expect(w.find('[data-test="review-drive"] [data-test="not-granted"]').text()).toContain(
			"drive.readonly"
		);
		expect(w.find('[data-test="context-cost"]').text()).toBe("Adds 5 tools to every conversation.");
		await w.find('[data-test="add"]').trigger("click");
		await flushPromises();
		expect(commitConnect).toHaveBeenCalledWith("h-3", "Google Workspace");
		expect(w.emitted("added")[0]).toEqual([["Gmail"]]);
	});

	it("strips styles and form controls from the description", () => {
		const w = mountSheet({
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

	it("an already committed sign-in still reports the addition", async () => {
		// The user finished in another tab, then opened the ?connect= link again.
		getConnectSession.mockResolvedValue({ status: "Committed", connector: "google-workspace" });
		const w = mountSheet({ connector: google, handle: "h-5" });
		await flushPromises();
		expect(w.find('[data-test="added"]').exists()).toBe(true);
		expect(w.emitted("added")).toHaveLength(1);
	});

	it("a resume that cannot read the session leaves no Loading text", async () => {
		getConnectSession.mockRejectedValue(new Error("Connection attempt not found"));
		const w = mountSheet({ connector: google, handle: "h-6" });
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toBe("Connection attempt not found");
		expect(w.text()).not.toContain("Loading…");
	});

	it("shows a failed sign-in inline with Try again, which drops the session", async () => {
		getConnectSession.mockResolvedValue({ status: "Failed", error_message: "Access was denied." });
		const w = mountSheet({ connector: google, handle: "h-4" });
		await flushPromises();
		expect(w.find('[data-test="error"]').text()).toBe("Access was denied.");
		expect(w.text()).not.toContain("Loading…");
		await w.find('[data-test="try-again"]').trigger("click");
		expect(abandonConnect).toHaveBeenCalledWith("h-4");
		expect(w.find('[data-test="continue"]').exists()).toBe(true);
	});
});
