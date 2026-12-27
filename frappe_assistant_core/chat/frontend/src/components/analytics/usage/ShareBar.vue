<template>
	<!-- The figure beside the bar says what it draws. -->
	<div class="share-bar" aria-hidden="true">
		<span
			v-for="segment in segments"
			:key="segment.key"
			class="share-segment"
			:style="{
				width: `${max ? (segment.value / max) * 100 : 0}%`,
				backgroundColor: `var(${segment.token})`,
			}"
			:title="segment.title"
		></span>
		<span v-if="hasRest" class="share-rest"></span>
	</div>
</template>

<script setup>
import { computed } from "vue";

const props = defineProps({
	// [{key, value, token, title?}]: each drawn `value / max` of the bar, in its token's colour.
	segments: { type: Array, required: true },
	max: { type: Number, required: true },
});

const hasRest = computed(() => props.segments.reduce((total, { value }) => total + value, 0) < props.max);
</script>

<style scoped>
/* The gaps show the surface behind, so the unused track is an element of its own. */
.share-bar {
	display: flex;
	gap: 2px;
	height: 8px;
	border-radius: 4px;
	overflow: hidden;
}

.share-rest {
	flex: 1 1 0;
	border-radius: 4px;
	background: var(--ql-subtle);
	box-shadow: inset 0 0 0 1px var(--ql-edge);
}
</style>
