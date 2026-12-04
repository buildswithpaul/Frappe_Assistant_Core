<template>
	<main class="page-app">
		<header class="page-app-header">
			<h1 class="page-app-title" :title="title">{{ title }}</h1>
			<div class="page-app-actions">
				<PageAppInstall />
				<button
					type="button"
					class="page-app-icon"
					data-test="page-app-refresh"
					:aria-label="__('Refresh')"
					:title="__('Refresh')"
					@click="load"
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M4 4v6h6M20 20v-6h-6M5.6 15a7 7 0 0011.8 2.6L20 14M4 10l2.6-3.6A7 7 0 0118.4 9" />
					</svg>
				</button>
			</div>
		</header>

		<p v-if="unsupported || scriptFailed" class="page-app-note" role="status">
			{{ unsupported ? __("This page uses parts of Desk this app can't run.") : __("Part of this page didn't load.") }}
			<a v-if="unsupported" class="page-app-open-desk" :href="boot.desk_url">{{ __("Open in Desk") }}</a>
		</p>

		<div class="page-app-body">
			<PageWritePrompt v-if="writeAsk" :request="writeAsk.request" :total="writeQueue.length" @decide="decideWrite" />
			<div v-if="state === 'gone'" class="page-app-message">
				<p>{{ __("This page is no longer available to you.") }}</p>
				<a class="page-app-desk" href="/app/fac-pages">{{ __("See your pages in Desk") }}</a>
			</div>
			<p v-else-if="state === 'failed'" class="page-app-message">{{ __("This page could not be shown.") }}</p>
			<p v-else-if="!page" class="page-app-message">{{ __("Loading…") }}</p>
			<PageView
				v-else
				:key="renderKey"
				:page="page"
				:user="boot.user"
				:page-name="boot.name"
				:ask-user="askUser"
				@unsupported="unsupported = $event"
				@error="onScriptError"
			/>
		</div>
	</main>
</template>

<script setup>
import { computed, ref } from "vue";

import { isSessionError } from "@/api/_core";
import { facPage } from "@/api/domains/facPage";
import PageView from "@/components/chat/pages/PageView.vue";
import PageWritePrompt from "@/components/chat/pages/PageWritePrompt.vue";
import { __ } from "@/utils/i18n";
import { logger } from "@/utils/logger";

import PageAppInstall from "./PageAppInstall.vue";

const props = defineProps({
	// window.fac_page_app, written by chat/page_app/renderer.py: {name, user, theme, desk_url}.
	boot: { type: Object, required: true },
});

// get_page refuses a page the viewer may no longer open with one of these.
const REFUSED = new Set([403, 404]);

const page = ref(null);
const state = ref("loading");
const scriptFailed = ref(false);
const unsupported = ref(null);
const renderKey = ref(0);
// Calls a personal page asked to make, one shown at a time: {request, resolve}.
const writeQueue = ref([]);
const writeAsk = computed(() => writeQueue.value[0] || null);
let request = 0;

const title = computed(() => page.value?.title || props.boot.name);

function refuseWrites() {
	writeQueue.value.splice(0).forEach((ask) => ask.resolve(false));
}

// Frappe deletes user_id when a session ends (frappe/auth.py clear_cookies), and only the first
// call after that answers 401: later ones are a Guest's 403, which is not a lost page.
function loggedOut() {
	const match = document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/);
	return !match || decodeURIComponent(match[1]) !== props.boot.user;
}

// Back here after signing in: the installed app opens on this address.
function signIn() {
	window.location.assign(`/login?redirect-to=${encodeURIComponent(window.location.pathname)}`);
}

async function load() {
	const current = ++request;
	scriptFailed.value = false;
	unsupported.value = null;
	try {
		const data = await facPage.getPage(props.boot.name);
		if (current !== request) return;
		if (!data || typeof data !== "object") throw new Error("get_page returned no page");
		refuseWrites();
		page.value = data;
		state.value = "shown";
		renderKey.value++;
	} catch (error) {
		if (current !== request) return;
		refuseWrites();
		if (isSessionError(error?.status, error?.raw) || loggedOut()) return signIn();
		logger.error("FAC Page app could not load its page", error);
		page.value = null;
		state.value = REFUSED.has(error?.status) ? "gone" : "failed";
	}
}

function onScriptError(error) {
	if (isSessionError(error?.status, error?.raw) || loggedOut()) return signIn();
	logger.error("FAC Page script failed", error);
	scriptFailed.value = true;
}

function askUser(ask) {
	return new Promise((resolve) => writeQueue.value.push({ request: ask, resolve }));
}

// "once", "page" or false.
function decideWrite(answer) {
	writeQueue.value.shift()?.resolve(answer);
}

load();
</script>

<style scoped>
.page-app {
	display: flex;
	flex-direction: column;
	height: 100dvh;
	background: var(--ql-bg);
	color: var(--ql-text);
}
/* Clear of the notch and status bar when installed full screen. */
.page-app-header {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: calc(10px + env(safe-area-inset-top)) 16px 10px;
	border-bottom: 1px solid var(--ql-border);
	background: var(--ql-surface);
}
.page-app-title {
	flex: 1;
	min-width: 0;
	margin: 0;
	overflow: hidden;
	font-size: 16px;
	font-weight: 600;
	white-space: nowrap;
	text-overflow: ellipsis;
}
.page-app-actions {
	display: flex;
	align-items: center;
	gap: 8px;
}
.page-app-icon {
	display: grid;
	place-items: center;
	width: 32px;
	height: 32px;
	border: 0;
	border-radius: 8px;
	background: transparent;
	color: var(--ql-text-secondary);
	cursor: pointer;
}
.page-app-icon:hover {
	background: var(--ql-subtle);
}
.page-app-icon svg {
	width: 18px;
	height: 18px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}
.page-app-note {
	margin: 0;
	padding: 8px 16px;
	border-bottom: 1px solid var(--ql-border);
	background: var(--ql-subtle);
	font-size: 13px;
	color: var(--ql-text-secondary);
}
.page-app-open-desk {
	margin-left: 6px;
	color: var(--ql-accent);
	font-weight: 600;
}
.page-app-body {
	position: relative;
	display: flex;
	flex-direction: column;
	flex: 1;
	min-height: 0;
	overflow: auto;
	padding: 14px 14px calc(14px + env(safe-area-inset-bottom));
}
.page-app-message {
	margin: auto;
	text-align: center;
	color: var(--ql-text-secondary);
}
.page-app-desk {
	color: var(--ql-accent);
	font-weight: 600;
}
</style>
