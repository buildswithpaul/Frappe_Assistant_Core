<template>
	<div v-if="visible" class="topics" data-test="push-topics">
		<div v-for="row in rows" :key="row.key" class="setting-item">
			<div class="setting-info">
				<label class="setting-label" :for="`topic-${row.key}`">{{ row.label }}</label>
				<p class="setting-description">{{ row.description }}</p>
			</div>
			<label class="toggle">
				<input
					:id="`topic-${row.key}`"
					type="checkbox"
					:data-test="`topic-${row.key}`"
					:checked="topics[row.key]"
					@change="save({ [row.key]: $event.target.checked })"
				/>
				<span class="toggle-slider"></span>
			</label>
		</div>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { api } from "@/api/client";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";

// Both switches act only on devices that are already on, so they show with this device on.
const props = defineProps({ deviceOn: { type: Boolean, default: false } });

const { showError } = useToast();
const topics = ref({ billing: false, news: false, show_billing: false });
const cloud = ref(false);
// The latest save wins: a slower, older response must not overwrite what the user did since.
let saveSeq = 0;

const visible = computed(() => cloud.value && props.deviceOn);
const rows = computed(() =>
	[
		{
			key: "billing",
			label: __("Billing alerts"),
			description: __("Warnings about your plan, credits and payments. Shown to admins only."),
			shown: topics.value.show_billing,
		},
		{
			key: "news",
			label: __("News and offers"),
			description: __("New features and special offers from FAC Cloud."),
			shown: true,
		},
	].filter((row) => row.shown),
);

onMounted(async () => {
	try {
		const status = await api.push.status();
		cloud.value = Boolean(status?.cloud);
		topics.value = { ...topics.value, ...status };
	} catch {
		// Chat off or no access: there is nothing to choose.
	}
});

async function save(patch) {
	const previous = topics.value;
	const seq = ++saveSeq;
	topics.value = { ...previous, ...patch };
	try {
		const saved = await api.push.topics(patch);
		if (seq === saveSeq) topics.value = { ...topics.value, ...saved };
	} catch (error) {
		if (seq === saveSeq) topics.value = previous;
		showError(error?.message || __("Could not save your notification settings."));
	}
}
</script>

<style scoped>
.setting-item {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding: 0.75rem 0;
	gap: 1rem;
	border-top: 1px solid var(--ql-border);
}
.setting-info {
	flex: 1;
	min-width: 0;
}
.setting-label {
	display: block;
	font-size: 0.875rem;
	font-weight: 500;
	color: var(--ql-text);
	cursor: pointer;
}
.setting-description {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	margin-top: 0.125rem;
}
.toggle {
	position: relative;
	display: inline-block;
	width: 44px;
	height: 24px;
	flex-shrink: 0;
}
.toggle input {
	opacity: 0;
	width: 100%;
	height: 100%;
	margin: 0;
	position: absolute;
	inset: 0;
	cursor: pointer;
	z-index: 1;
}
.toggle-slider {
	position: absolute;
	inset: 0;
	background-color: var(--ql-border);
	border-radius: 24px;
	transition: background-color 0.2s ease;
}
.toggle-slider::before {
	position: absolute;
	content: "";
	height: 18px;
	width: 18px;
	left: 3px;
	bottom: 3px;
	background-color: var(--ql-surface);
	border-radius: 50%;
	transition: transform 0.2s ease;
	box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}
.toggle input:checked + .toggle-slider {
	background-color: var(--ql-accent);
}
.toggle input:checked + .toggle-slider::before {
	transform: translateX(20px);
}
.toggle input:focus-visible + .toggle-slider {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}
</style>
