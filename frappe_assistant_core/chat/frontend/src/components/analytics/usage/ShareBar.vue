<template>
	<!-- The figure beside the bar says what it draws. -->
	<div class="share-bar" aria-hidden="true">
		<span
			v-for="segment in drawn"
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

// A 0 draws nothing, so the track after it is the whole bar.
const drawn = computed(() => props.segments.filter((segment) => segment.value > 0));
const hasRest = computed(
	() => !props.max || drawn.value.reduce((total, { value }) => total + value, 0) < props.max,
);
</script>

<style scoped>
/* The gaps show the surface behind, so the unused track is an element of its own. */
.share-bar {
	display: flex;
	gap: 2px;
	height: 6px;
	border-radius: 3px;
	overflow: hidden;
}

/* Joined to the last segment (the flex gap taken back, no left edge), so that a very small one
   does not stand alone like a tick. */
.share-rest {
	flex: 1 1 0;
	margin-left: -2px;
	border-radius: 0 3px 3px 0;
	background: var(--ql-track);
	box-shadow:
		inset 0 1px var(--ql-track-edge),
		inset 0 -1px var(--ql-track-edge),
		inset -1px 0 var(--ql-track-edge);
}

.share-rest:first-child {
	margin-left: 0;
	border-radius: 3px;
	box-shadow: inset 0 0 0 1px var(--ql-track-edge);
}
</style>
