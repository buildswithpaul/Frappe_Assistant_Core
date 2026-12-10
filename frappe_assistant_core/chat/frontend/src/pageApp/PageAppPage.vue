<template>
	<p v-if="unsupported || scriptFailed" class="page-app-note" role="status">
		{{ unsupported ? __("This page uses parts of Desk this app can't run.") : __("Part of this page didn't load.") }}
		<a v-if="unsupported" class="page-app-open-desk" :href="deskUrl">{{ __("Open in Desk") }}</a>
	</p>

	<div class="page-app-body">
		<PageWritePrompt v-if="writeAsk" :request="writeAsk.request" :total="writeQueue.length" @decide="decideWrite" />
		<div v-if="state === 'gone'" class="page-app-message">
			<p>{{ __("This page is no longer available to you.") }}</p>
			<p v-if="refusal" data-test="page-refusal">{{ refusal }}</p>
			<a class="page-app-desk" href="/app/fac-pages">{{ __("See your pages in Desk") }}</a>
		</div>
		<p v-else-if="state === 'failed'" class="page-app-message">{{ __("This page could not be shown.") }}</p>
		<p v-else-if="!page" class="page-app-message">{{ __("Loading…") }}</p>
		<PageView
			v-else
			ref="view"
			:key="renderKey"
			:page="page"
			:user="user"
			:page-name="name"
			:ask-user="askUser"
			@unsupported="unsupported = $event"
			@error="onScriptError"
			@present-key="emit('present-key', $event)"
		/>
	</div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";

import { isSessionError } from "@/api/_core";
import { facPage } from "@/api/domains/facPage";
import PageView from "@/components/chat/pages/PageView.vue";
import PageWritePrompt from "@/components/chat/pages/PageWritePrompt.vue";
import { __ } from "@/utils/i18n";
import { logger } from "@/utils/logger";
import { refusalReason } from "@/utils/pageRefusal";

// One page of a page app or a group's tab: fetched with get_page and drawn as beside the chat.
const props = defineProps({
	name: { type: String, required: true },
	user: { type: String, required: true },
});
const emit = defineEmits(["title", "present-key"]);

// get_page refuses a page the viewer may no longer open with one of these.
const REFUSED = new Set([403, 404]);

const page = ref(null);
const state = ref("loading");
// The server's reason for refusing the page, such as a blocked marketplace pack.
const refusal = ref("");
const scriptFailed = ref(false);
const unsupported = ref(null);
const renderKey = ref(0);
const view = ref(null);
// Calls a personal page asked to make, one shown at a time: {request, resolve}.
const writeQueue = ref([]);
const writeAsk = computed(() => writeQueue.value[0] || null);
let request = 0;

const deskUrl = computed(() => `/app/fac-pages/${encodeURIComponent(props.name)}`);

function refuseWrites() {
	writeQueue.value.splice(0).forEach((ask) => ask.resolve(false));
}

// Frappe deletes user_id when a session ends (frappe/auth.py clear_cookies), and only the first
// call after that answers 401: later ones are a Guest's 403, which is not a lost page.
function loggedOut() {
	const match = document.cookie.match(/(?:^|;\s*)user_id=([^;]*)/);
	return !match || decodeURIComponent(match[1]) !== props.user;
}

// Back here after signing in, on the same tab of a group: the installed app opens on this address.
function signIn() {
	const back = window.location.pathname + (window.location.hash || "");
	window.location.assign(`/login?redirect-to=${encodeURIComponent(back)}`);
}

async function load() {
	const current = ++request;
	scriptFailed.value = false;
	unsupported.value = null;
	try {
		const data = await facPage.getPage(props.name);
		if (current !== request) return;
		if (!data || typeof data !== "object") throw new Error("get_page returned no page");
		refuseWrites();
		page.value = data;
		state.value = "shown";
		renderKey.value++;
		emit("title", data.title || props.name);
	} catch (error) {
		if (current !== request) return;
		refuseWrites();
		if (isSessionError(error?.status, error?.raw) || loggedOut()) return signIn();
		logger.error("FAC Page app could not load its page", error);
		page.value = null;
		refusal.value = refusalReason(error);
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

// A page that did not load is presented as one slide saying so.
function messageDeck(message) {
	const state = { index: 0, count: 1, titles: [message] };
	return { start: () => state, show: () => state, stop: () => {} };
}

const MESSAGES = {
	gone: () => __("This page is no longer available to you."),
	failed: () => __("This page could not be shown."),
};

/** This page's Present deck, once its load has settled. */
async function deck() {
	if (state.value === "loading") {
		await new Promise((resolve) => {
			const stop = watch(state, (value) => value !== "loading" && (stop(), resolve()));
		});
	}
	await nextTick();
	if (state.value !== "shown") return messageDeck(MESSAGES[state.value]());
	return view.value?.deck() || messageDeck(MESSAGES.failed());
}

load();

defineExpose({ reload: load, deck });
</script>

<style scoped>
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
