// FAC Chat service worker: makes the SPA installable, opens it fast, and shows
// an offline page when there is no connection. It never caches anything
// user-specific: the rendered /copilot page carries the user's boot data and
// CSRF token, so navigations always go to the network.
//
// Served at /copilot/sw.js by chat/service_worker.py, not from /assets/: a
// worker can only control pages under the path its script is served from.

import { cleanupOutdatedCaches, matchPrecache, precacheAndRoute } from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";
import { CacheFirst } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { NOTIFICATION_OPEN_MESSAGE } from "./utils/notificationOpen.js";
import { SHARE_TARGET_PATH, SHARED_CHAT_URL, storeShare } from "./utils/sharedFromApps.js";

const SPA_BASE = "/assets/frappe_assistant_core/chat/spa/";
const OFFLINE_PAGE = `${SPA_BASE}offline.html`;

// What the first screen needs (the entry script, its static imports and CSS,
// fonts, icons and the offline page), injected at build time by vite-plugin-pwa.
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// Every other build chunk, such as the diagram renderers or the workflow
// builder, is cached the first time it is used. File names carry a content
// hash, so a cached copy is never stale; the expiry only bounds the cache.
registerRoute(
	({ url }) => url.origin === self.location.origin && url.pathname.startsWith(`${SPA_BASE}assets/`),
	new CacheFirst({
		cacheName: "fac-chat-chunks",
		plugins: [new ExpirationPlugin({ maxEntries: 200, purgeOnQuotaError: true })],
	})
);

registerRoute(
	new NavigationRoute(
		async ({ request }) => {
			try {
				return await fetch(request);
			} catch {
				return (await matchPrecache(OFFLINE_PAGE)) || Response.error();
			}
		},
		// Only the SPA's own pages; Desk, /api and the rest of the site are untouched.
		{ allowlist: [/^\/copilot(\/|$)/] }
	)
);

// Push notifications (chat/push_alerts.py): FACO needs an approval, or a reply failed,
// while the user was away. The payload carries the conversation's title only.
const NOTIFICATION_ICON = `${SPA_BASE}icons/icon-192.png`;

self.addEventListener("push", (event) => {
	let message = {};
	try {
		message = event.data?.json() || {};
	} catch {
		// An unreadable payload still shows a notification: browsers require one per push.
	}
	const url = typeof message.url === "string" && message.url.startsWith("/copilot/") ? message.url : "/copilot/chat";
	const shown = self.registration.showNotification(message.title || "FAC Chat", {
		body: message.body || "",
		tag: message.tag || "fac-chat",
		renotify: true,
		icon: NOTIFICATION_ICON,
		badge: NOTIFICATION_ICON,
		data: { url },
	});
	const badge = message.kind === "approval" ? self.navigator.setAppBadge?.().catch(() => {}) : null;
	event.waitUntil(Promise.all([shown, badge]));
});

// Open the conversation: focus a FAC Chat window that is already open, else open one.
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const url = new URL(event.notification.data?.url || "/copilot/chat", self.location.origin).href;
	event.waitUntil(
		self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (windows) => {
			const open = windows.find((client) => new URL(client.url).pathname.startsWith("/copilot"));
			if (!open) return self.clients.openWindow(url);
			// The app moves itself there (utils/notificationOpen.js), without reloading.
			open.postMessage({ type: NOTIFICATION_OPEN_MESSAGE, url });
			return open.focus();
		})
	);
});

// Another app shared text or files into FAC Chat (manifest share_target). Keep the share
// and open a new chat, which offers it to the user before anything reaches the composer:
// any site can POST here, and fetch metadata (Sec-Fetch-Site) is not visible to a worker. A 303 turns the POST into the
// GET of the chat page, so a reload does not post the share again.
registerRoute(
	({ url }) => url.origin === self.location.origin && url.pathname === SHARE_TARGET_PATH,
	async ({ request }) => {
		try {
			await storeShare(self.caches, await request.formData());
		} catch {
			// An unreadable share still opens the chat, just without it.
		}
		return Response.redirect(SHARED_CHAT_URL, 303);
	},
	"POST"
);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
