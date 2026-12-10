<template>
	<div class="pack-contents">
		<p v-if="heading" class="pack-contents__version" data-test="contents-version">{{ heading }}</p>
		<section v-if="pages.length" class="pack-contents__section">
			<h2 class="pack-contents__title">{{ __("Pages") }}</h2>
			<article v-for="page in pages" :key="page.slug" class="pack-page">
				<img
					v-if="page.preview_url"
					class="pack-page__preview"
					:src="page.preview_url"
					:alt="__('Preview of {0}', [page.title])"
					loading="lazy"
					referrerpolicy="no-referrer"
					data-test="page-preview"
				/>
				<div class="pack-page__body">
					<div class="pack-page__head">
						<strong>{{ page.title }}</strong>
						<a v-if="page.source_url" :href="page.source_url" target="_blank" rel="noopener noreferrer" data-test="source-link">
							{{ __("View files") }}
						</a>
					</div>
					<p class="pack-page__label">{{ __("Reads and changes") }}</p>
					<ul class="pack-page__describe" data-test="page-describe">
						<li v-for="line in page.describe" :key="line">{{ line }}</li>
					</ul>
					<ul v-if="page.missing?.length" class="pack-page__missing">
						<li v-for="line in page.missing" :key="line">{{ line }}</li>
					</ul>
				</div>
			</article>
		</section>

		<section v-if="otherItems.length" class="pack-contents__section">
			<h2 class="pack-contents__title">{{ __("Skills and prompts") }}</h2>
			<ul class="pack-contents__items">
				<li v-for="item in otherItems" :key="`${item.kind}-${item.key}`">
					<span>{{ item.title }}</span>
					<span class="pack-contents__kind">{{ item.kind === "skills" ? __("Skill") : __("Prompt") }}</span>
					<a v-if="item.source_url" :href="item.source_url" target="_blank" rel="noopener noreferrer" data-test="source-link">
						{{ __("View file") }}
					</a>
				</li>
			</ul>
		</section>
	</div>
</template>

<script setup>
import { computed } from "vue";
import { __ } from "@/utils/i18n";

const props = defineProps({
	// preview_install's or installed_pack's answer: items and pages, with links at one commit.
	preview: { type: Object, required: true },
	// Which version the contents describe.
	heading: { type: String, default: "" },
});

const pages = computed(() => props.preview.pages || []);
const otherItems = computed(() => (props.preview.items || []).filter((item) => item.kind !== "pages"));
</script>

<style scoped>
.pack-contents {
	display: flex;
	flex-direction: column;
	gap: 20px;
}
.pack-contents__version {
	margin: 0;
	font-size: 12px;
	color: var(--ql-text-muted);
}
.pack-contents__section {
	display: flex;
	flex-direction: column;
	gap: 10px;
}
.pack-contents__title {
	margin: 0;
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}
.pack-page {
	display: flex;
	flex-wrap: wrap;
	gap: 12px;
	padding: 12px;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
}
.pack-page__preview {
	width: 220px;
	max-width: 100%;
	aspect-ratio: 16 / 10;
	object-fit: cover;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}
.pack-page__body {
	flex: 1 1 220px;
	min-width: 0;
	font-size: 13px;
	color: var(--ql-text);
}
.pack-page__head {
	display: flex;
	flex-wrap: wrap;
	justify-content: space-between;
	gap: 8px;
}
.pack-page__label {
	margin: 8px 0 2px;
	font-size: 11px;
	color: var(--ql-text-muted);
}
.pack-page__describe,
.pack-page__missing {
	margin: 0;
	padding-left: 18px;
}
.pack-page__missing {
	margin-top: 6px;
	color: var(--ql-danger);
}
.pack-contents__items {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin: 0;
	padding: 0;
	list-style: none;
	font-size: 13px;
	color: var(--ql-text);
}
.pack-contents__items li {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	gap: 8px;
}
.pack-contents__kind {
	font-size: 11px;
	color: var(--ql-text-muted);
}
a {
	color: var(--ql-accent);
}
</style>
