<template>
	<main class="page-app">
		<PageAppHeader :title="title" @refresh="pageRef?.reload()">
			<PageAppTabs v-if="pages.length > 1" :pages="pages" :active="active" @select="select" />
		</PageAppHeader>
		<PageAppPage :key="current.name" ref="pageRef" :name="current.name" :user="boot.user" @title="pageTitle = $event" />
	</main>
</template>

<script setup>
import { computed, onBeforeUnmount, ref } from "vue";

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

function select(index) {
	active.value = index;
	if (isGroup) window.location.hash = encodeURIComponent(pages[index].name);
}

const onHashChange = () => {
	active.value = fromHash();
};
window.addEventListener("hashchange", onHashChange);
onBeforeUnmount(() => window.removeEventListener("hashchange", onHashChange));
</script>

<style scoped>
.page-app {
	display: flex;
	flex-direction: column;
	height: 100dvh;
	background: var(--ql-bg);
	color: var(--ql-text);
}
</style>
