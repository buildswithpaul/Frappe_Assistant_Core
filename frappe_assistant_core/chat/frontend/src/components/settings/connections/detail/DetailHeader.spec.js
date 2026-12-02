import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import DetailHeader from "./DetailHeader.vue";

// The catalog as AR serves it (chat/api/connectors.py): the connector carries an icon URL and its
// apps carry their own; a row names both with `connector` and `connector_app`.
const CONNECTORS = [
	{
		slug: "google",
		icon: "https://ar.example/google.svg",
		apps: [{ app_key: "docs", icon: "https://ar.example/docs.svg" }],
	},
];

const mountHeader = (connection, connectors = CONNECTORS) =>
	mount(DetailHeader, { props: { connection, connectors } });

describe("DetailHeader", () => {
	it("the header shows the app's logo", () => {
		const w = mountHeader({ server_name: "Google Docs", connector: "google", connector_app: "docs", status: "Active" });
		expect(w.find('[data-test="logo-image"]').attributes("src")).toBe("https://ar.example/docs.svg");
		expect(w.find('[data-test="logo-letter"]').exists()).toBe(false);
	});

	it("a manual connection's header shows its letter", () => {
		// A connection added by URL has no `connector`, so no catalog row can match it.
		const w = mountHeader({ server_name: "Acme", status: "Active", endpoint_url: "https://acme.test/mcp" });
		expect(w.find('[data-test="logo-letter"]').text()).toBe("A");
		expect(w.find('[data-test="logo-image"]').exists()).toBe(false);
	});

	it("falls back to the letter when the catalog has gone", () => {
		// A retired connector: the row still names it, the catalog no longer lists it.
		const w = mountHeader({ server_name: "Notion", connector: "notion", status: "Active" }, []);
		expect(w.find('[data-test="logo-letter"]').text()).toBe("N");
	});

	it("offers Sign in again only when the sign-in expired", async () => {
		const expired = mountHeader({ server_name: "Acme", status: "Token Expired" });
		expect(expired.find('[data-test="reconnect"]').exists()).toBe(true);
		await expired.find('[data-test="reconnect"]').trigger("click");
		expect(expired.emitted("reconnect")).toEqual([["Acme"]]);
		expect(mountHeader({ server_name: "Acme", status: "Active" }).find('[data-test="reconnect"]').exists()).toBe(false);
	});
});
