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
	</div>
</template>

<script setup>
defineProps({
	// [{key, value, token, title?}]: each drawn `value / max` of the bar, in its token's colour.
	segments: { type: Array, required: true },
	max: { type: Number, required: true },
});
</script>

<style scoped>
.share-bar {
	display: flex;
	gap: 2px;
	height: 8px;
	border-radius: 4px;
	overflow: hidden;
	background: var(--ql-subtle);
	/* Shows where the unused track ends; the segments paint over it. */
	box-shadow: inset 0 0 0 1px var(--ql-edge);
}
</style>
