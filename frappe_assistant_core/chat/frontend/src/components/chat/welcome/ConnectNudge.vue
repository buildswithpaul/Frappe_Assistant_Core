<template>
	<div v-if="nudge" class="cn" role="status" data-test="connect-nudge">
		<button type="button" class="cn-body" data-test="connect-nudge-action" @click="act">
			{{ nudge.text }}
		</button>
		<button type="button" class="cn-dismiss" :aria-label="__('Dismiss')" data-test="connect-nudge-dismiss" @click="dismiss">
			×
		</button>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { useTemplateStore } from "@/stores/templateStore";
import { __ } from "@/utils/i18n";

const emit = defineEmits(["use-template", "navigate"]);

const DISMISS_KEY = "faco.connect_nudge_dismissed";

const connections = useConnectionsStore();
const templateStore = useTemplateStore();

function readDismissed() {
	try {
		return localStorage.getItem(DISMISS_KEY) === "1";
	} catch {
		return false;
	}
}
const dismissed = ref(readDismissed());

// The prompt's own name on its server: "review-pr" for "GitHub:review-pr".
function promptName(t) {
	return t.original_name || t.name.slice(t.name.indexOf(":") + 1);
}

// First external server that has a prompt, in connection order.
const connectedPrompt = computed(() => {
	for (const c of connections.external) {
		const prompt = templateStore.templates.find((t) => t.server === c.server_name);
		if (prompt) return { server: c.server_name, name: promptName(prompt), template: prompt };
	}
	return null;
});

const catalogOffersConnector = computed(() => connections.connectors.some((c) => c.plan_allowed));

// One nudge at most: a connected server's prompt wins over the catalog invitation.
const nudge = computed(() => {
	if (dismissed.value) return null;
	if (connectedPrompt.value) {
		const { server, name, template } = connectedPrompt.value;
		return { text: __("{0} is connected — try /{1}", [server, name]), template };
	}
	if (!connections.hasExternal && catalogOffersConnector.value) {
		return { text: __("Connect the tools you use"), path: "/settings/connections" };
	}
	return null;
});

function act() {
	if (nudge.value.template) emit("use-template", nudge.value.template);
	else emit("navigate", nudge.value.path);
}

function dismiss() {
	dismissed.value = true;
	try {
		localStorage.setItem(DISMISS_KEY, "1");
	} catch {
		// Private mode: the nudge stays hidden for this visit only.
	}
}

// The catalog only feeds the invitation, which shows only while nothing external
// is connected and the nudge was never dismissed: otherwise it is a wasted call.
onMounted(async () => {
	if (dismissed.value) return;
	await connections.load();
	if (connections.loaded && !connections.hasExternal) connections.loadConnectors();
});
</script>

<style scoped>
.cn {
	display: flex; align-items: center; gap: 10px;
	font-size: 12.5px; text-align: left; padding: 6px 2px;
}
.cn-body {
	flex: 1; min-width: 0; text-align: left;
	background: none; border: none; padding: 0; cursor: pointer;
	color: var(--ql-accent); font-weight: 600; font-size: 12.5px;
}
.cn-body:hover { color: var(--ql-accent-hover); }
.cn-dismiss {
	background: none; border: none; cursor: pointer; padding: 0 4px;
	color: var(--ql-text-muted); font-size: 15px; line-height: 1;
}
.cn-dismiss:hover { color: var(--ql-text); }
</style>
