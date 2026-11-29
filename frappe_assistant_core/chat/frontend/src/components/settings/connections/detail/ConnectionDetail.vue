<template>
	<div class="connection-detail" data-test="connection-detail">
		<h2>{{ server }}</h2>
	</div>
</template>

<script setup>
// Placeholder so the route resolves; Task 5 replaces it with the real detail view.
defineProps({
	server: { type: String, required: true },
});
</script>
