<template>
	<section class="sfa" role="region" :aria-label="__('Shared from another app')" data-test="shared-from-app">
		<p class="sfa-title">{{ __("Shared from another app") }}</p>
		<p v-if="share.text" class="sfa-text" data-test="shared-text">{{ share.text }}</p>
		<ul v-if="share.files.length" class="sfa-files">
			<li v-for="file in share.files" :key="file.name" data-test="shared-file">{{ file.name }}</li>
		</ul>
		<div class="sfa-actions">
			<button type="button" class="sfa-discard" data-test="discard-share" @click="$emit('discard')">
				{{ __("Discard") }}
			</button>
			<button type="button" class="sfa-add" data-test="add-share" @click="$emit('add')">
				{{ __("Add to message") }}
			</button>
		</div>
	</section>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// Shows a share before anything reaches the composer, so the user sees what arrived and
// chooses to use it. See useSharedFromApps for why a share is never applied on its own.
defineProps({
	share: { type: Object, required: true },
});
defineEmits(["add", "discard"]);
</script>

<style scoped>
.sfa {
	margin: 0 12px 8px;
	padding: 10px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg, 10px);
	background: var(--ql-surface);
}

.sfa-title {
	margin: 0 0 4px;
	font-size: 12px;
	font-weight: 600;
	letter-spacing: 0.02em;
	color: var(--ql-text-secondary);
}

.sfa-text {
	margin: 0;
	font-size: 14px;
	line-height: 1.45;
	color: var(--ql-text);
	white-space: pre-line;
	overflow-wrap: anywhere;
	display: -webkit-box;
	-webkit-line-clamp: 4;
	-webkit-box-orient: vertical;
	overflow: hidden;
}

.sfa-files {
	margin: 6px 0 0;
	padding: 0;
	list-style: none;
	font-size: 13px;
	color: var(--ql-text-secondary);
	overflow-wrap: anywhere;
}

.sfa-actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
	margin-top: 10px;
}

.sfa-actions button {
	min-height: 36px;
	padding: 0 14px;
	border-radius: 8px;
	font-size: 14px;
	font-weight: 600;
	cursor: pointer;
}

.sfa-discard {
	border: 1px solid var(--ql-border);
	background: transparent;
	color: var(--ql-text);
}

.sfa-add {
	border: 1px solid var(--ql-accent);
	background: var(--ql-accent);
	color: #fff;
}
</style>
