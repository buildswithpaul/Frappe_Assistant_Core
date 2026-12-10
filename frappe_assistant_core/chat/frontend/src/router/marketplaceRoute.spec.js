import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => ({ api: { user: { getCurrent: vi.fn() } } }));

import { api } from "@/api/client";
import router from "@/router";

const signIn = (is_admin) =>
	api.user.getCurrent.mockResolvedValue({ user: "u@example.invalid", is_admin, status: "ready" });

describe("marketplace routes", () => {
	beforeEach(async () => {
		setActivePinia(createPinia());
		api.user.getCurrent.mockReset();
		signIn(true);
		await router.push("/chat");
	});

	it("serves the marketplace and a pack's page", () => {
		expect(router.resolve("/marketplace").name).toBe("marketplace");
		const pack = router.resolve("/marketplace/packs/p1");
		expect(pack.name).toBe("marketplace-pack");
		expect(pack.params.pack).toBe("p1");
	});

	it.each(["/settings/packs", "/settings/my-packs"])("sends the retired %s to the marketplace", async (path) => {
		await router.push(path);
		expect(router.currentRoute.value.fullPath).toBe("/marketplace");
	});

	it("sends the old template marketplace to the marketplace's Workflows tab", async () => {
		await router.push("/agents?tab=marketplace");
		expect(router.currentRoute.value.fullPath).toBe("/marketplace?tab=workflows");
	});

	it("keeps a member who is not an admin on Agents rather than bouncing them to Profile", async () => {
		signIn(false);
		await router.push("/agents?tab=marketplace");
		expect(router.currentRoute.value.fullPath).toBe("/agents");
	});

	it("turns a member who is not an admin away from the marketplace", async () => {
		signIn(false);
		await router.push("/marketplace");
		expect(router.currentRoute.value.fullPath).toBe("/settings/profile");
	});
});
