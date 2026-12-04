import { describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { setActivePinia, createPinia } from "pinia";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

vi.mock("@/api/client", () => ({
	api: { notifications: { get: vi.fn().mockResolvedValue({ notifications: [] }), dismiss: vi.fn() } },
}));
import NotificationBell from "@/components/notifications/NotificationBell.vue";

// Redmine #35466: on a phone the bell sits near the right edge, and the panel hung from it
// ran off the left of the screen.
const here = dirname(fileURLToPath(import.meta.url));
const sfc = readFileSync(join(here, "NotificationCenter.vue"), "utf8");
const phone = sfc.slice(sfc.indexOf("<style")).match(/@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";

describe("notifications panel on a phone", () => {
	it("spans the screen instead of hanging from the bell", () => {
		const panel = phone.match(/\.notif-center\s*\{([^}]*)\}/)?.[1] || "";
		expect(panel).toMatch(/position:\s*fixed/);
		expect(panel).toMatch(/left:\s*0\.5rem/);
		expect(panel).toMatch(/right:\s*0\.5rem/);
		expect(panel).toMatch(/top:\s*calc\(var\(--notif-anchor-bottom/);
	});

	it("opens just below where the bell is on screen", async () => {
		setActivePinia(createPinia());
		const w = mount(NotificationBell, { attachTo: document.body });
		w.find(".notif-bell-wrap").element.getBoundingClientRect = () => ({ bottom: 61.4 });
		await w.find("[data-testid='bell-button']").trigger("click");
		expect(w.find(".notif-bell-wrap").attributes("style")).toContain("--notif-anchor-bottom: 61px");
		w.unmount();
	});
});
