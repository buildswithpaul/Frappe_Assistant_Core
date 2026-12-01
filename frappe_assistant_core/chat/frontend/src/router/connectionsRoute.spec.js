import { beforeEach, describe, expect, it } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import router from "@/router";

describe("connections routes", () => {
	beforeEach(() => setActivePinia(createPinia()));

	it("serves Connections as a page of its own, beside Knowledge and Agents", () => {
		expect(router.resolve("/connections").name).toBe("connections");
		const detail = router.resolve("/connections/Notion");
		expect(detail.name).toBe("connection");
		expect(detail.params.server).toBe("Notion");
	});

	it("still lands an OAuth return on the old Settings URL, keeping its connect handle", async () => {
		// AR's callback redirects to /copilot/settings/connections?connect=<handle> (CONNECT_DEEP_LINK_PATH).
		await router.push("/settings/connections?connect=h1");
		expect(router.currentRoute.value.fullPath).toBe("/connections?connect=h1");
	});

	it("moves an old detail link to the new page", async () => {
		await router.push("/settings/connections/R%26D%20%2F%20Notion");
		expect(router.currentRoute.value.name).toBe("connection");
		expect(router.currentRoute.value.params.server).toBe("R&D / Notion");
	});
});
