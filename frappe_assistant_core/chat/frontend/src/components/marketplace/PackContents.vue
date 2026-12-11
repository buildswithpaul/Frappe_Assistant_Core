<template>
	<div class="pack-contents">
		<p v-if="heading" class="pack-contents__version" data-test="contents-version">{{ heading }}</p>

		<section v-if="pages.length" class="pack-contents__section" data-test="section-pages">
			<h2 class="pack-contents__title">
				{{ __("Pages") }}<span class="pack-contents__count">{{ pages.length }}</span>
			</h2>
			<PackPage v-for="page in pages" :key="page.slug" :page="page" />
		</section>

		<section v-if="items.length" class="pack-contents__section" data-test="section-assistant">
			<h2 class="pack-contents__title">
				{{ __("What the assistant gains") }}<span class="pack-contents__count">{{ items.length }}</span>
			</h2>
			<PackAssistantItems :items="items" />
		</section>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";
import PackAssistantItems from "./PackAssistantItems.vue";
import PackPage from "./PackPage.vue";

const props = defineProps({
	// preview_install's or installed_pack's answer: items and pages, with links at one commit.
	preview: { type: Object, required: true },
	// Which version the contents describe.
	heading: { type: String, default: "" },
});

// Pages first: they are what a user sees; skills and prompts change only what the assistant knows.
const pages = computed(() => props.preview.pages || []);
// The answer's items list every record, pages too; pages have their own section above.
const ASSISTANT_KINDS = new Set(["skills", "prompts"]);
const items = computed(() => (props.preview.items || []).filter((item) => ASSISTANT_KINDS.has(item.kind)));
</script>

<style scoped>
.pack-contents {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-6);
}

.pack-contents__version {
	margin: 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}

.pack-contents__section {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
}

.pack-contents__title {
	display: flex;
	align-items: baseline;
	gap: var(--ql-space-2);
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}

.pack-contents__count {
	font-size: 12px;
	font-weight: 500;
	color: var(--ql-text-muted);
	font-variant-numeric: tabular-nums;
}
</style>
