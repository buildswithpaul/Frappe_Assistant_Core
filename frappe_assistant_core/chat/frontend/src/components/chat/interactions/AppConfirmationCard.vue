<template>
	<InteractionShell
		:title="title"
		:app="app ? { name: app } : null"
		:decided="hasDecision"
	>
		<!-- eslint-disable-next-line vue/no-v-html -- AR escapes the message; renderMarkdown, then htmlPreview's allowlist -->
		<div class="confirm-message" v-html="messageHtml"></div>
		<p class="confirm-note" data-test="app-confirmation-note">{{ note }}</p>
		<template #actions-start>
			<div v-if="hasDecision" class="decided-banner" role="status">{{ decidedLabel }}</div>
		</template>
		<template v-if="!hasDecision" #actions>
			<button
				class="ql-btn ql-btn-reject ql-btn-ghost"
				data-test="app-confirmation-deny"
				:disabled="submitting"
				@click="emit('respond', answers.deny)"
			>
				{{ answers.denyText }}
			</button>
			<button
				class="ql-btn ql-btn-approve"
				data-test="app-confirmation-allow"
				:disabled="submitting"
				@click="emit('respond', answers.allow)"
			>
				{{ answers.allowText }}
			</button>
		</template>
	</InteractionShell>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { renderMarkdown } from "@/utils/markdown";
import { htmlPreview } from "@/utils/htmlPreview";
import InteractionShell from "./InteractionShell.vue";
import { confirmationAnswers, confirmationApp, wasAllowed } from "./appConfirmation";

const props = defineProps({
	block: { type: Object, required: true },
	submitting: { type: Boolean, default: false },
});
// respond: the exact answer string AR sent for the button pressed.
const emit = defineEmits(["respond"]);

const app = computed(() => confirmationApp(props.block));
const answers = computed(() => confirmationAnswers(props.block));
const hasDecision = computed(() => Boolean(props.block.decision));

const title = computed(() =>
	app.value ? __("{0} asks you to confirm", [app.value]) : __("An app asks you to confirm"),
);
const note = computed(() => (app.value ? __("From {0}, not FACO", [app.value]) : __("From the app, not FACO")));

// A third-party message: markdown first, then the strict allowlist, so nothing it carries can run.
const messageHtml = computed(() => htmlPreview(renderMarkdown(String(props.block.question ?? ""))));

const decidedLabel = computed(() =>
	wasAllowed(props.block, props.block.decision?.response) ? __("Allowed once") : __("Not allowed"),
);
</script>

<style scoped>
.confirm-message {
	font-size: 14px;
	line-height: 1.5;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.confirm-message :deep(p) {
	margin: 0;
}

.confirm-message :deep(p + p) {
	margin-top: 6px;
}

.confirm-note {
	margin: 8px 0 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.decided-banner {
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-accent);
}
</style>
