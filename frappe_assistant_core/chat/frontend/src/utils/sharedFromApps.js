// What another app shared into FAC Chat (Android's share sheet, through the manifest's
// share_target). The service worker receives the POST, keeps the share here and opens the
// chat; the chat takes it once. Both sides use the Cache API, the one store a service worker
// and its pages share. One share is kept at a time: a new one replaces the last.

export const SHARE_CACHE = "fac-chat-share";
export const SHARE_TARGET_PATH = "/copilot/share-target";
export const SHARED_CHAT_URL = "/copilot/chat?shared=1";
const META_KEY = "/copilot/__share__/meta";
const fileKey = (i) => `/copilot/__share__/file/${i}`;

/**
 * Keep a share for the chat to pick up.
 *
 * @param {CacheStorage} caches
 * @param {FormData} form the share_target POST: title, text, url and files
 */
export async function storeShare(caches, form) {
	await caches.delete(SHARE_CACHE);
	const cache = await caches.open(SHARE_CACHE);
	const files = form.getAll("files").filter((f) => typeof f === "object" && f.size > 0);
	await Promise.all(files.map((file, i) => cache.put(fileKey(i), new Response(file))));
	const meta = {
		title: stringField(form, "title"),
		text: stringField(form, "text"),
		url: stringField(form, "url"),
		files: files.map((file) => ({ name: file.name, type: file.type })),
	};
	await cache.put(META_KEY, new Response(JSON.stringify(meta), { headers: { "Content-Type": "application/json" } }));
}

/**
 * Take the waiting share, once. Resolves to null when there is none.
 *
 * @param {CacheStorage} caches
 * @returns {Promise<{ text: string, files: File[] } | null>}
 */
export async function takeShare(caches) {
	if (!(await caches.has(SHARE_CACHE))) return null;
	const cache = await caches.open(SHARE_CACHE);
	const metaResponse = await cache.match(META_KEY);
	if (!metaResponse) {
		await caches.delete(SHARE_CACHE);
		return null;
	}
	const meta = await metaResponse.json();
	const files = await Promise.all(
		meta.files.map(async ({ name, type }, i) => {
			const blob = await (await cache.match(fileKey(i)))?.blob();
			return blob ? new File([blob], name, { type }) : null;
		})
	);
	await caches.delete(SHARE_CACHE);
	return { text: sharedText(meta), files: files.filter(Boolean) };
}

/**
 * One draft from the parts a share carries. Apps fill them inconsistently: a browser
 * sends the page title and its URL, many apps put the URL inside the text as well, so a
 * part already contained in another is left out.
 */
export function sharedText({ title = "", text = "", url = "" }) {
	const parts = [];
	for (const part of [title, text, url].map((p) => p.trim()).filter(Boolean)) {
		if (parts.some((kept) => kept.includes(part))) continue;
		parts.push(part);
	}
	return parts.join("\n");
}

function stringField(form, name) {
	const value = form.get(name);
	return typeof value === "string" ? value : "";
}
