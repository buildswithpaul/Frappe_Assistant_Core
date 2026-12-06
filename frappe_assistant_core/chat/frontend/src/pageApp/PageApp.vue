<template>
	<main class="page-app">
		<PageAppHeader
			:title="title"
			:can-ask="canAsk"
			@refresh="pageRef?.reload()"
			@present="present"
			@ask="ask"
		>
			<PageAppTabs v-if="pages.length > 1" :pages="pages" :active="active" @select="select" />
		</PageAppHeader>
		<!-- Present's controls belong here, not to one page, so full screen and the keys outlast a tab change. -->
		<div ref="stage" class="page-app-stage">
			<PageAppPage
				:key="current.name"
				ref="pageRef"
				:name="current.name"
				:user="boot.user"
				@title="pageTitle = $event"
				@present-key="presenting?.key?.($event)"
			/>
		</div>
	</main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref } from "vue";

import { isNarrow } from "@/composables/usePagePanel";
import { groupDeck } from "@/utils/groupDeck";
import { __ } from "@/utils/i18n";
import { mountPresentControls } from "@/utils/pagePresent";

import PageAppHeader from "./PageAppHeader.vue";
import PageAppPage from "./PageAppPage.vue";
import PageAppTabs from "./PageAppTabs.vue";

const props = defineProps({
	// window.fac_page_app, written by chat/page_app/renderer.py: a page's {kind: "page", name, user,
	// theme} or a group's {kind: "group", name, title, user, theme, pages: [{name, title}]}.
	boot: { type: Object, required: true },
});

const isGroup = props.boot.kind === "group";
const pages = isGroup ? props.boot.pages : [{ name: props.boot.name }];
const pageRef = ref(null);
const pageTitle = ref("");

// The tab shown is in the hash, so refresh, back and a shared link keep it. A name the viewer
// cannot open is not in `pages` and opens the first tab.
function fromHash() {
	let name = "";
	try {
		name = decodeURIComponent(window.location.hash.slice(1));
	} catch {
		// A malformed hash is ignored.
	}
	return Math.max(
		pages.findIndex((page) => page.name === name),
		0
	);
}

const active = ref(fromHash());
const current = computed(() => pages[active.value]);
const title = computed(() => (isGroup ? props.boot.title : pageTitle.value || props.boot.name));

// boot.can_chat: the viewer may use FAC Chat (renderer.py _group_shell). A single page's app asks from Desk.
const canAsk = isGroup && Boolean(props.boot.can_chat);

// The same prompt as a page's Ask FACO in Desk; the chat opens the page beside it.
function ask() {
	const { name, title: tabTitle } = current.value;
	const prompt = `${__("About the page “{0}” ({1}):", [tabTitle, name])} `;
	const url = `/copilot/chat?prompt=${encodeURIComponent(prompt)}&page=${encodeURIComponent(name)}`;
	window.open(url, "_blank", "noopener");
}

// A tab picked by hand is a history entry; one Present moves to replaces it, so back leaves the
// presentation rather than stepping through its pages.
function select(index, { replace = false } = {}) {
	active.value = index;
	if (!isGroup) return;
	const hash = `#${encodeURIComponent(pages[index].name)}`;
	if (replace) window.history.replaceState(window.history.state, "", hash);
	else window.location.hash = hash;
}

// Back or forward (Android's back gesture, Alt+Left) during Present would swap the page out from
// under the deck, so it stops Present first.
const onHashChange = () => {
	const index = fromHash();
	if (index === active.value) return;
	presenting?.stop?.();
	active.value = index;
};
window.addEventListener("hashchange", onHashChange);

// A start token until the controls are up, then their handle, as in PageView.
const stage = ref(null);
let presenting = null;

async function openTab(index) {
	if (index !== active.value) select(index, { replace: true });
	await nextTick();
	return pageRef.value.deck();
}

async function present() {
	if (presenting) return;
	const token = {};
	presenting = token;
	const deck = isGroup
		? groupDeck({ count: pages.length, start: active.value, open: openTab, titleOf: (i) => pages[i].title })
		: await pageRef.value.deck();
	try {
		const handle = await mountPresentControls({
			container: stage.value,
			deck,
			fullscreen: !isNarrow(),
			theme: () => document.documentElement.getAttribute("data-theme"),
			onExit: () => {
				presenting = null;
			},
		});
		if (presenting === token && handle.active) presenting = handle;
	} catch {
		if (presenting === token) presenting = null;
	}
}

onBeforeUnmount(() => {
	window.removeEventListener("hashchange", onHashChange);
	presenting?.stop?.();
});
</script>

<style scoped>
.page-app-stage {
	display: flex;
	flex-direction: column;
	flex: 1;
	min-height: 0;
}
.page-app {
	display: flex;
	flex-direction: column;
	height: 100dvh;
	background: var(--ql-bg);
	color: var(--ql-text);
}
</style>
