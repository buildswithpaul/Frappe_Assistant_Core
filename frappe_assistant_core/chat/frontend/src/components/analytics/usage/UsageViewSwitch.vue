<template>
	<SegmentedToggle
		class="usage-view-switch"
		:model-value="modelValue"
		:options="options"
		:label="__('Usage view')"
		@update:model-value="emit('update:modelValue', $event)"
	/>
</template>

<script setup>
import { __ } from "@/utils/i18n";
import SegmentedToggle from "./SegmentedToggle.vue";

defineProps({
	modelValue: { type: String, default: "workspace" },
});

const emit = defineEmits(["update:modelValue"]);

const options = [
	{ value: "workspace", label: __("Workspace") },
	{ value: "me", label: __("Me") },
];
</script>
