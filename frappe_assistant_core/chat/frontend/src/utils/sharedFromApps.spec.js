// @vitest-environment node
// Node has the real File, FormData and Response a service worker gets; jsdom's File is not a
// Blob Node's Response can read.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARE_CACHE, SHARE_TARGET_PATH, sharedText, storeShare, takeShare } from "./sharedFromApps";
import { ALLOWED_UPLOAD_EXTENSIONS } from "@/composables/useComposerAttachments";

const __dirname = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(readFileSync(join(__dirname, "../../public/manifest.webmanifest"), "utf8"));

// The Cache API as a browser exposes it to a page and its service worker, kept in memory.
function memoryCaches() {
	const stores = new Map();
	return {
		stores,
		async has(name) {
			return stores.has(name);
		},
		async delete(name) {
			return stores.delete(name);
		},
		async open(name) {
			if (!stores.has(name)) stores.set(name, new Map());
			const entries = stores.get(name);
			return {
				async put(key, response) {
					entries.set(key, await response.arrayBuffer());
				},
				async match(key) {
					return entries.has(key) ? new Response(entries.get(key)) : undefined;
				},
			};
		},
	};
}

function shareForm({ title, text, url, files = [] } = {}) {
	const form = new FormData();
	if (title !== undefined) form.set("title", title);
	if (text !== undefined) form.set("text", text);
	if (url !== undefined) form.set("url", url);
	for (const file of files) form.append("files", file);
	return form;
}

describe("a share from another app", () => {
	let caches;
	beforeEach(() => {
		caches = memoryCaches();
	});

	it("reaches the chat with its text and files intact", async () => {
		const pdf = new File(["%PDF-1.7 invoice"], "invoice.pdf", { type: "application/pdf" });
		await storeShare(caches, shareForm({ title: "Invoice", text: "Please check this", files: [pdf] }));

		const share = await takeShare(caches);

		expect(share.text).toBe("Invoice\nPlease check this");
		expect(share.files).toHaveLength(1);
		expect(share.files[0].name).toBe("invoice.pdf");
		expect(share.files[0].type).toBe("application/pdf");
		expect(await share.files[0].text()).toBe("%PDF-1.7 invoice");
	});

	it("is taken once, so a reload does not paste it again", async () => {
		await storeShare(caches, shareForm({ text: "hello" }));
		await takeShare(caches);
		expect(await takeShare(caches)).toBeNull();
		expect(caches.stores.has(SHARE_CACHE)).toBe(false);
	});

	it("replaces an earlier share that was never picked up", async () => {
		await storeShare(caches, shareForm({ text: "old", files: [new File(["a"], "a.png", { type: "image/png" })] }));
		await storeShare(caches, shareForm({ text: "new" }));
		const share = await takeShare(caches);
		expect(share.text).toBe("new");
		expect(share.files).toHaveLength(0);
	});

	it("skips empty file fields an app sends with a text-only share", async () => {
		await storeShare(caches, shareForm({ text: "only text", files: [new File([], "")] }));
		expect((await takeShare(caches)).files).toHaveLength(0);
	});

	it("is nothing when no share is waiting", async () => {
		expect(await takeShare(caches)).toBeNull();
	});
});

describe("sharedText", () => {
	it("leaves out a URL the text already carries", () => {
		expect(sharedText({ title: "Report", text: "Look https://x.test/r", url: "https://x.test/r" })).toBe(
			"Report\nLook https://x.test/r"
		);
	});

	it("keeps a browser's title and URL on separate lines", () => {
		expect(sharedText({ title: "Q3 sales", url: "https://x.test/q3" })).toBe("Q3 sales\nhttps://x.test/q3");
	});
});

describe("the manifest's share target", () => {
	it("posts to the path the service worker answers", () => {
		expect(manifest.share_target.action).toBe(SHARE_TARGET_PATH);
		expect(manifest.share_target.method).toBe("POST");
		expect(manifest.share_target.enctype).toBe("multipart/form-data");
	});

	it("offers only file types the composer can upload", () => {
		const accepted = manifest.share_target.params.files[0].accept.filter((a) => a.startsWith("."));
		expect(accepted.length).toBeGreaterThan(0);
		expect(accepted.filter((ext) => !ALLOWED_UPLOAD_EXTENSIONS.includes(ext))).toEqual([]);
	});
});
