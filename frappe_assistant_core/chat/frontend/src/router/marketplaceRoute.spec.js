import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => ({ api: { user: { getCurrent: vi.fn() }, capabilities: { get: vi.fn() } } }));

import { api } from "@/api/client";
import router from "@/router";

// The guards read who this is and what AR offers; a cold deep link has neither loaded yet.
function signIn({ admin, templates = true }) {
	api.user.getCurrent.mockResolvedValue({ user: "u@example.invalid", is_admin: admin, status: "ready" });
	api.capabilities.get.mockResolvedValue({ features: {}, marketplace: { marketplace_enabled: templates } });
}
const landOn = async (path) => {
	await router.push(path);
	return router.currentRoute.value.fullPath;
};

describe("marketplace routes", () => {
	beforeEach(async () => {
		setActivePinia(createPinia());
		api.user.getCurrent.mockReset();
		api.capabilities.get.mockReset();
		signIn({ admin: true });
		await router.push("/chat");
	});

	it("serves the marketplace and a pack's page", () => {
		expect(router.resolve("/marketplace").name).toBe("marketplace");
		const pack = router.resolve("/marketplace/packs/p1");
		expect(pack.name).toBe("marketplace-pack");
		expect(pack.params.pack).toBe("p1");
	});

	it.each(["/settings/packs", "/settings/my-packs"])("sends the retired %s to the marketplace", async (path) => {
		expect(await landOn(path)).toBe("/marketplace");
	});

	it("sends the old template marketplace to the marketplace's Workflows tab", async () => {
		expect(await landOn("/agents?tab=marketplace")).toBe("/marketplace?tab=workflows");
	});

	it("lets an admin open a pack's page", async () => {
		expect(await landOn("/marketplace/packs/p1")).toBe("/marketplace/packs/p1");
	});

	describe("for a member who is not an admin", () => {
		it("follows Home's template link to the Workflows tab", async () => {
			signIn({ admin: false });
			expect(await landOn("/agents?tab=marketplace")).toBe("/marketplace?tab=workflows");
		});

		it("opens the marketplace on Workflows, never Packs", async () => {
			signIn({ admin: false });
			expect(await landOn("/marketplace")).toBe("/marketplace?tab=workflows");
		});

		it("cannot reach a pack's page", async () => {
			signIn({ admin: false });
			expect(await landOn("/marketplace/packs/p1")).toBe("/marketplace?tab=workflows");
		});

		it("stays on Agents and is kept out of the marketplace when AR offers no templates", async () => {
			signIn({ admin: false, templates: false });
			expect(await landOn("/agents?tab=marketplace")).toBe("/agents");
			expect(await landOn("/marketplace")).toBe("/chat");
			expect(await landOn("/marketplace/packs/p1")).toBe("/chat");
		});
	});
});
