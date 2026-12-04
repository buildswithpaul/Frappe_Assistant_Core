<template>
	<section class="directory-section" :aria-labelledby="headingId" data-test="directory-section">
		<header class="directory-section__head">
			<h2 :id="headingId" class="directory-section__title">{{ section.title }}</h2>
			<span v-if="!featured" class="directory-section__count" data-test="section-count">{{ count }}</span>
		</header>
		<div class="directory-section__grid" :class="{ 'is-featured': featured }">
			<AppCard
				v-for="entry in section.apps"
				:key="entry.id"
				:entry="entry"
				:featured="featured"
				@open="emit('open', $event)"
			/>
			<slot name="after" />
		</div>
	</section>
</template>

<script setup>
import { computed, useId } from "vue";
import { __ } from "@/utils/i18n";
import AppCard from "./AppCard.vue";

// One heading of the directory (Featured, a category, or search results) and its grid of cards.
const props = defineProps({
	section: { type: Object, required: true },
});

const emit = defineEmits(["open"]);

const headingId = useId();
const featured = computed(() => props.section.id === "featured");
const count = computed(() => {
	const n = props.section.apps.length;
	return n === 1 ? __("1 app") : __("{0} apps", [n]);
});
</script>

<style scoped>
.directory-section__head {
	display: flex;
	align-items: baseline;
	gap: 10px;
	margin-bottom: 14px;
}

.directory-section__title {
	margin: 0;
	font-family: var(--ql-font-display);
	font-size: 20px;
	font-weight: 600;
	line-height: 1.2;
	color: var(--ql-text);
}

.directory-section__count {
	font-size: 13px;
	color: var(--ql-text-secondary);
}

.directory-section__grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(min(248px, 100%), 1fr));
	gap: 14px;
}

.directory-section__grid.is-featured {
	grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
	gap: 16px;
}

/* Two cards across on a phone; Featured keeps one wide card a row. */
@media (max-width: 640px) {
	.directory-section__grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 10px;
	}

	.directory-section__grid.is-featured {
		grid-template-columns: minmax(0, 1fr);
		gap: 12px;
	}
}
</style>
