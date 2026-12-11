<template>
	<div class="packs-toolbar">
		<TabButtons
			:model-value="kind ?? 'all'"
			:options="kindOptions"
			:aria-label="__('Show packs that contain')"
			data-test="filter-kind"
			@update:model-value="(value) => emit('update:kind', value === 'all' ? null : value)"
		/>
		<Dropdown :options="repoOptions" align="start">
			<Button variant="outline" icon-right="lucide-chevron-down" data-test="filter-repo">
				{{ repoLabel }}
			</Button>
		</Dropdown>
		<Dropdown v-if="categories.length" :options="categoryOptions" align="start">
			<Button variant="outline" icon-right="lucide-chevron-down" data-test="filter-category">
				{{ category || __("All categories") }}
			</Button>
		</Dropdown>
		<span v-if="count !== null" class="packs-toolbar__count" data-test="packs-count">{{ countLabel }}</span>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { Button, Dropdown, TabButtons } from "frappe-ui";
import { __ } from "@/utils/i18n";

// The Packs tab's filters: what a pack contains, which repo it comes from, and its category.
const props = defineProps({
	kind: { type: String, default: null },
	repo: { type: String, default: null },
	repos: { type: Array, default: () => [] },
	category: { type: String, default: null },
	// The category names to offer, already sorted.
	categories: { type: Array, default: () => [] },
	// null while the list loads: "0 packs" there would be a false claim.
	count: { type: Number, default: null },
});
const emit = defineEmits(["update:kind", "update:repo", "update:category"]);

const kindOptions = [
	{ label: __("All"), value: "all" },
	{ label: __("Skills"), value: "skills" },
	{ label: __("Prompts"), value: "prompts" },
	{ label: __("Pages"), value: "pages" },
];

const repoTitle = (repo) => repo.title || repo.url;

const repoOptions = computed(() => [
	{ label: __("All repos"), onClick: () => emit("update:repo", null) },
	...props.repos.map((repo) => ({ label: repoTitle(repo), onClick: () => emit("update:repo", repo.name) })),
]);

const categoryOptions = computed(() => [
	{ label: __("All categories"), onClick: () => emit("update:category", null) },
	...props.categories.map((name) => ({ label: name, onClick: () => emit("update:category", name) })),
]);

const repoLabel = computed(() => {
	const picked = props.repos.find((repo) => repo.name === props.repo);
	return picked ? repoTitle(picked) : __("All repos");
});

const countLabel = computed(() => (props.count === 1 ? __("1 pack") : __("{0} packs", [props.count])));
</script>

<style scoped>
.packs-toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--ql-space-3);
}

.packs-toolbar__count {
	margin-left: auto;
	font-size: 13px;
	color: var(--ql-text-secondary);
	font-variant-numeric: tabular-nums;
}
</style>
