import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Redmine #35466: iOS shows apple-touch-startup-image while an installed app loads, and a
// blank white screen when no link matches the phone's exact screen.
const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const html = readFileSync(join(root, "index.html"), "utf8");
const links = [...html.matchAll(/<link rel="apple-touch-startup-image" media="([^"]+)" href="([^"]+)">/g)].map(
	([, media, href]) => ({ media, href })
);

describe("iPhone launch screens", () => {
	it("links an image for every screen in both themes", () => {
		expect(links.length).toBeGreaterThanOrEqual(22);
		const light = links.filter((l) => l.media.includes("prefers-color-scheme: light"));
		const dark = links.filter((l) => l.media.includes("prefers-color-scheme: dark"));
		expect(light.length).toBe(dark.length);
	});

	it("covers the iPhone 17's 402 x 874 screen", () => {
		expect(links.some((l) => /device-width: 402px\) and \(device-height: 874px/.test(l.media))).toBe(true);
	});

	it("points every link at a file the build ships", () => {
		for (const { href } of links) {
			const file = href.replace("/assets/frappe_assistant_core/chat/spa/", "");
			expect(existsSync(join(root, "public", file)), file).toBe(true);
		}
	});

	it("keeps them out of the precache: iOS reads them from the page, not the service worker", () => {
		const config = readFileSync(join(root, "vite.config.js"), "utf8");
		expect(config).toMatch(/globIgnores: \[[^\]]*"splash\/\*\*"/);
	});
});
