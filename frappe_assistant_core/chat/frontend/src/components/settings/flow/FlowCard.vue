<template>
	<section class="flow-card">
		<h3 class="flow-card__title">{{ title }}</h3>
		<slot />
	</section>
</template>

<script setup>
defineProps({
	title: { type: String, required: true },
});
</script>

<style scoped>
.flow-card {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
	background: var(--ql-surface);
}

.flow-card__title {
	margin: 0;
	font-size: 0.875rem;
	font-weight: 600;
	color: var(--ql-text);
}
</style>
