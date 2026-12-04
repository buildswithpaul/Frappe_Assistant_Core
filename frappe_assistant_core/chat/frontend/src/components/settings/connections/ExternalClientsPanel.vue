<template>
	<section v-if="endpointUrl" class="external-clients-panel" data-test="external-clients-panel">
		<h3 class="external-clients-panel__heading">
			<span class="lucide-link external-clients-panel__icon" aria-hidden="true" />
			{{ __("Use FAC from other apps") }}
		</h3>
		<p class="external-clients-panel__body">
			{{ __("Add this address to Claude Desktop or any MCP client to reach this site with your permissions.") }}
		</p>
		<div class="external-clients-panel__url-row">
			<code class="external-clients-panel__url" :title="endpointUrl">{{ endpointUrl }}</code>
			<Button
				variant="ghost"
				size="sm"
				:icon="copied ? 'lucide-check' : 'lucide-copy'"
				:aria-label="copied ? __('Copied') : __('Copy the address')"
				data-test="copy"
				@click="copyUrl"
			/>
			<span class="external-clients-panel__status" role="status">{{ copied ? __("Copied") : "" }}</span>
		</div>
	</section>
</template>

<script setup>
import { ref } from "vue";
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The other direction: the rest of the page is what FAC reaches out to; this is how another app
// reaches in. A card in the Connected tab's right-hand column.
const props = defineProps({
	endpointUrl: { type: String, default: "" },
});

const copied = ref(false);

async function copyUrl() {
	try {
		await navigator.clipboard.writeText(props.endpointUrl);
		copied.value = true;
		setTimeout(() => (copied.value = false), 1500);
	} catch {
		copied.value = false;
	}
}
</script>

<style scoped>
.external-clients-panel {
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
}

.external-clients-panel__heading {
	display: flex;
	align-items: center;
	gap: 6px;
	margin: 0 0 10px;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text-secondary);
}

.external-clients-panel__icon {
	font-size: 14px;
}

.external-clients-panel__body {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.external-clients-panel__url-row {
	display: flex;
	align-items: center;
	gap: 6px;
	margin-top: 10px;
	padding: 4px 4px 4px 10px;
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.external-clients-panel__url {
	flex: 1;
	min-width: 0;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	font-family: var(--ql-font-mono);
	font-size: 12px;
	color: var(--ql-text-secondary);
}

/* Announces the copy; the icon's change alone says nothing to a screen reader. */
.external-clients-panel__status {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip-path: inset(50%);
	white-space: nowrap;
}
</style>
