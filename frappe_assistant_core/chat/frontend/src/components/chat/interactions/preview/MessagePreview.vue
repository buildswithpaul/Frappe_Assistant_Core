<template>
	<div class="message-preview" data-test="message-preview">
		<dl v-if="rows.length" class="message-envelope">
			<template v-for="row in rows" :key="row.label">
				<dt class="envelope-key">{{ row.label }}</dt>
				<dd class="envelope-value">{{ row.value }}</dd>
			</template>
		</dl>
		<h4 v-if="subject" class="message-subject">{{ subject }}</h4>
		<iframe
			v-if="reportFrame"
			sandbox=""
			:srcdoc="reportFrame"
			:title="__('Email preview')"
			class="message-frame"
			data-test="message-frame"
		></iframe>
		<!-- eslint-disable-next-line vue/no-v-html -- htmlPreview's strict allowlist, via renderMessageBody -->
		<div v-else-if="rendered.html" class="message-body" data-test="message-body" v-html="rendered.html"></div>
		<div v-else-if="rendered.text" class="message-body message-text" data-test="message-body">{{ rendered.text }}</div>
		<p v-if="hiddenNote" class="message-note message-hidden">{{ hiddenNote }}</p>
		<p v-if="attachmentLine" class="message-note" data-test="message-attachments">
			<svg class="note-icon" viewBox="0 0 24 24" aria-hidden="true">
				<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
			</svg>
			{{ attachmentLine }}
		</p>
		<p v-if="senderLine" class="message-note message-sender">{{ senderLine }}</p>
	</div>
</template>

<script setup>
// A message as it will arrive: who it goes to, its subject and its body. FAC's own message tools
// also pass their server preview, which knows the sending account; a connected app's send does not.
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import { emailFrame, renderMessageBody } from "@/utils/messageTools";

defineOptions({ name: "MessagePreview" });

const props = defineProps({
	to: { type: Array, default: () => [] },
	cc: { type: Array, default: () => [] },
	bcc: { type: Array, default: () => [] },
	subject: { type: String, default: "" },
	body: { type: String, default: "" },
	attachments: { type: Number, default: 0 },
	// FAC's own tools: get_message_preview's answer (sender, will_email, body_html, is_report).
	preview: { type: Object, default: null },
});

const rows = computed(() =>
	[
		{ label: __("To"), value: (props.to || []).join(", ") },
		{ label: __("Cc"), value: (props.cc || []).join(", ") },
		{ label: __("Bcc"), value: (props.bcc || []).join(", ") },
	].filter((row) => row.value),
);

const serverHtml = computed(() => props.preview?.body_html || "");
const reportFrame = computed(() => (serverHtml.value && props.preview.is_report ? emailFrame(serverHtml.value) : ""));

const rendered = computed(() =>
	// The server's styling is all the preview leaves out of its own rendering, so there is nothing to count.
	serverHtml.value ? { ...renderMessageBody(serverHtml.value), hiddenCount: 0 } : renderMessageBody(props.body),
);

const hiddenNote = computed(() => {
	const count = rendered.value.hiddenCount;
	if (!count) return "";
	return count === 1
		? __("1 part of this email is not shown here but will be sent.")
		: __("{0} parts of this email are not shown here but will be sent.", [count]);
});

const attachmentLine = computed(() => {
	if (!props.attachments) return "";
	return props.attachments === 1 ? __("1 attachment") : __("{0} attachments", [props.attachments]);
});

const senderLine = computed(() => {
	if (!props.preview) return "";
	if (props.preview.will_email === false) return __("Recorded on the ticket; Helpdesk won't email it.");
	return props.preview.sender ? __("Sends from {0}", [props.preview.sender]) : "";
});
</script>

<style scoped>
.message-preview {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 0 16px 14px;
}

.message-envelope {
	display: grid;
	grid-template-columns: 44px 1fr;
	gap: 3px 10px;
	margin: 0;
	padding-bottom: 10px;
	border-bottom: 1px dashed var(--ql-border);
	font-size: 13px;
	line-height: 1.45;
}

.envelope-key {
	color: var(--ql-text-secondary);
}

.envelope-value {
	margin: 0;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

/* Georgia stands in where the display serif is not loaded (the Desk widget). */
.message-subject {
	margin: 4px 0 0;
	font-family: var(--ql-font-display, Georgia, serif);
	font-size: 17px;
	font-weight: 600;
	line-height: 1.3;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

/* A bounded box: a long email scrolls inside the card instead of stretching it. */
.message-body {
	max-height: 240px;
	overflow-y: auto;
	padding: 10px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md, 8px);
	background: var(--ql-surface);
	font-size: 13.5px;
	line-height: 1.55;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.message-frame {
	width: 100%;
	height: 360px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md, 8px);
	background: #fff;
}

.message-body :deep(table) {
	width: 100%;
	margin: 0 0 10px;
	border-collapse: collapse;
}

.message-body :deep(th),
.message-body :deep(td) {
	padding: 5px 8px 5px 0;
	border-bottom: 1px solid var(--ql-border);
	text-align: start;
	vertical-align: top;
}

.message-text {
	white-space: pre-wrap;
}

.message-body :deep(p) {
	margin: 0 0 8px;
}

.message-body :deep(p:last-child) {
	margin-bottom: 0;
}

.message-body :deep(a) {
	color: var(--ql-accent);
}

.message-note {
	display: flex;
	align-items: center;
	gap: 6px;
	margin: 0;
	font-size: 12px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

/* Mixed toward the body text, as the frame's amber pill is, so 12px stays legible (AA). */
.message-hidden {
	color: color-mix(in srgb, var(--ql-warning) 70%, var(--ql-text));
}

.note-icon {
	flex: none;
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-width: 2;
	stroke-linecap: round;
	stroke-linejoin: round;
}
</style>
