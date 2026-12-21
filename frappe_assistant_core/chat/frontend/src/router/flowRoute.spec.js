import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => ({
	api: { user: { getCurrent: vi.fn() } },
}));

import { api } from "@/api/client";
import router from "@/router";

describe("Flow setup route", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		// An admin's answer, as the access check gives it in production.
		api.user.getCurrent.mockReset().mockResolvedValue({ user: "a@example.com", is_admin: true, status: "ready" });
	});

	it("lives under Connections, on a path no connection's name can shadow", () => {
		expect(router.resolve("/connections/flow/setup").name).toBe("connections-flow");
		// A connection that happens to be called "flow" still opens as a connection.
		expect(router.resolve("/connections/flow").name).toBe("connection");
	});

	it("moves the old Settings > Flow address to the new place", async () => {
		await router.push("/settings/flow");
		expect(router.currentRoute.value.name).toBe("connections-flow");
		expect(router.currentRoute.value.fullPath).toBe("/connections/flow/setup");
	});

	it("turns a non-admin away from the page", async () => {
		api.user.getCurrent.mockResolvedValue({ user: "u@example.com", is_admin: false, status: "ready" });
		await router.push("/connections");
		await router.push("/connections/flow/setup");
		expect(router.currentRoute.value.path).toBe("/settings/profile");
	});
});
