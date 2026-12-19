<template>
	<div v-if="flow?.connected" class="flow-notice">
		<p class="flow-notice-text" data-test="flow-usage">
			{{ __("Flow used {0} credits this month", [Number(flow.credits_used || 0).toLocaleString(undefined, { maximumFractionDigits: 1 })]) }}
		</p>
		<p v-if="flow.paused" class="flow-notice-text flow-notice-paused" role="alert" data-test="flow-paused">
			{{ __("Out of credits: Flow and FAC Chat are paused until you buy credits or your credits renew.") }}
		</p>
	</div>
</template>

<script setup>
import { __ } from "@/utils/i18n";

// `flow` is AR's usage.flow ({connected, credits_used, since, paused}). It is null on an AR that
// predates the block, and `connected` is false for a site with no enabled Flow key: one whose Flow
// does not use FAC Cloud, or one that pressed Stop (which revokes the key). Both say nothing, so
// such a site sees no Flow copy even when credits_used still reports what its keys spent earlier.
defineProps({
	flow: { type: Object, default: null },
});
</script>

<style scoped>
.flow-notice {
	margin-bottom: 16px;
	padding: 12px 14px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	background: var(--ql-subtle);
}

.flow-notice-text {
	margin: 0;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text);
}

.flow-notice-paused {
	margin-top: 6px;
	font-weight: 600;
	color: var(--ql-gold);
}
</style>
