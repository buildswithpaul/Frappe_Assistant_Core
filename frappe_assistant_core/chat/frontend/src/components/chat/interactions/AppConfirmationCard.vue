<template>
	<InteractionShell
		:title="title"
		:app="app ? { name: app, logo } : null"
		:decided="hasDecision"
	>
		<div class="confirm-message" data-test="app-confirmation-message">{{ message }}</div>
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
import { httpsIconUrl } from "@/utils/iconUrl";
import { reasonField } from "@/utils/toolNames";
import { htmlText } from "@/utils/htmlText";
import InteractionShell from "./InteractionShell.vue";
import { confirmationAnswers, confirmationApp, wasAllowed } from "./appConfirmation";

const props = defineProps({
	block: { type: Object, required: true },
	submitting: { type: Boolean, default: false },
});
// respond: the exact answer string AR sent for the button pressed.
const emit = defineEmits(["respond"]);

const app = computed(() => confirmationApp(props.block));
const logo = computed(() => httpsIconUrl(reasonField(props.block, "app_icon")));
const answers = computed(() => confirmationAnswers(props.block));
const hasDecision = computed(() => Boolean(props.block.decision));

const title = computed(() =>
	app.value ? __("{0} asks you to confirm", [app.value]) : __("An app asks you to confirm"),
);
const note = computed(() => (app.value ? __("From {0}, not FACO", [app.value]) : __("From the app, not FACO")));

// The app wrote this text, so it is shown as plain text: no markdown link can hide where it goes and
// no heading can pose as FACO. htmlText only decodes the entities AR escaped it with.
const message = computed(() => htmlText(props.block.question));

const decidedLabel = computed(() =>
	wasAllowed(props.block, props.block.decision?.response) ? __("Allowed once") : __("Not allowed"),
);
</script>

<style scoped>
.confirm-message {
	padding: 0 16px;
	white-space: pre-wrap;
	font-size: 14px;
	line-height: 1.5;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.confirm-note {
	margin: 8px 0 0;
	padding: 0 16px 4px;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.decided-banner {
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-accent);
}
</style>
