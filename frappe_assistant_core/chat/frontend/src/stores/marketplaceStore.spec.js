import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => ({
	api: {
		marketplace: {
			listRepos: vi.fn(),
			listPacks: vi.fn(),
			addRepo: vi.fn(),
			previewInstall: vi.fn(),
			installPack: vi.fn(),
			previewUpdate: vi.fn(),
			previewRollback: vi.fn(),
			updatePack: vi.fn(),
			rollbackPack: vi.fn(),
			uninstallPack: vi.fn(),
			skippedArPacks: vi.fn(),
		},
	},
}));

import { api } from "@/api/client";
import { useMarketplaceStore } from "./marketplaceStore";

const mp = api.marketplace;

describe("marketplaceStore", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		Object.values(mp).forEach((fn) => fn.mockReset());
		mp.listPacks.mockResolvedValue([]);
		mp.listRepos.mockResolvedValue([]);
	});

	it("loads the packs FAC Cloud could not install, and reloads them after an install", async () => {
		mp.skippedArPacks.mockResolvedValue([{ pack_id: "ops-basics", pack: "p1" }]);
		mp.previewInstall.mockResolvedValue({ commit: "c1" });
		mp.installPack.mockResolvedValue({ installed: "IP-1" });
		const store = useMarketplaceStore();
		await store.loadSkipped();
		expect(store.skipped).toEqual([{ pack_id: "ops-basics", pack: "p1" }]);
		mp.skippedArPacks.mockResolvedValue([]);
		await store.previewInstall("p1");
		await store.install("p1", {});
		expect(store.skipped).toEqual([]);
	});

	it("loads packs for the repo and kind asked for", async () => {
		mp.listPacks.mockResolvedValue([{ name: "p1" }]);
		const store = useMarketplaceStore();
		await store.loadPacks({ repo: "r1", kind: "pages" });
		expect(mp.listPacks).toHaveBeenCalledWith({ repo: "r1", kind: "pages" });
		expect(store.packs).toEqual([{ name: "p1" }]);
	});

	it("keeps the error when a load fails", async () => {
		mp.listPacks.mockRejectedValue({ userMessage: "No access" });
		const store = useMarketplaceStore();
		await store.loadPacks();
		expect(store.error).toBe("No access");
		expect(store.loading).toBe(false);
	});

	it("installs at the commit the admin previewed", async () => {
		mp.previewInstall.mockResolvedValue({ commit: "c1", pages: [] });
		mp.installPack.mockResolvedValue({ installed: "IP-1", skipped: [] });
		const store = useMarketplaceStore();
		await store.previewInstall("p1");
		const result = await store.install("p1", { board: ["Sales User"] });
		expect(mp.installPack).toHaveBeenCalledWith("p1", "c1", { board: ["Sales User"] });
		expect(result.installed).toBe("IP-1");
		expect(mp.listPacks).toHaveBeenCalled();
	});

	it("refuses to install a pack it has not previewed", async () => {
		const store = useMarketplaceStore();
		await expect(store.install("p1", {})).rejects.toThrow();
		expect(mp.installPack).not.toHaveBeenCalled();
	});

	it("confirms an update at the commit its preview showed", async () => {
		mp.previewUpdate.mockResolvedValue({ to_commit: "c2", widens: true });
		mp.updatePack.mockResolvedValue({ applied: true, skipped: [] });
		const store = useMarketplaceStore();
		await store.previewUpdate("IP-1");
		await store.update("IP-1");
		expect(mp.updatePack).toHaveBeenCalledWith("IP-1", "c2");
	});

	it("confirms a rollback at the commit its preview showed", async () => {
		mp.previewRollback.mockResolvedValue({ to_commit: "c1", widens: false });
		mp.rollbackPack.mockResolvedValue({ applied: true, skipped: [] });
		const store = useMarketplaceStore();
		await store.previewRollback("IP-1");
		await store.rollback("IP-1");
		expect(mp.rollbackPack).toHaveBeenCalledWith("IP-1", "c1");
	});

	it("reloads repos and packs after adding a repo", async () => {
		mp.addRepo.mockResolvedValue({ repo: "r2" });
		const store = useMarketplaceStore();
		await store.addRepo("https://github.com/acme/packs", "");
		expect(mp.addRepo).toHaveBeenCalledWith("https://github.com/acme/packs", "");
		expect(mp.listRepos).toHaveBeenCalled();
		expect(mp.listPacks).toHaveBeenCalled();
	});
});
