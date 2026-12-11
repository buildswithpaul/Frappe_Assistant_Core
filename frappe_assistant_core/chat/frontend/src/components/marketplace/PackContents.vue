<template>
	<div class="pack-contents">
		<p v-if="heading" class="pack-contents__version" data-test="contents-version">{{ heading }}</p>

		<section v-if="pages.length" class="pack-contents__section" data-test="section-pages">
			<h2 class="pack-contents__title">
				{{ __("Pages") }}<span class="pack-contents__count">{{ pages.length }}</span>
			</h2>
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
						<h3 class="pack-page__name">{{ page.title }}</h3>
						<a
							v-if="page.source_url"
							class="pack-contents__link"
							:href="page.source_url"
							target="_blank"
							rel="noopener noreferrer"
							data-test="source-link"
						>
							{{ __("View files") }}<span class="lucide-arrow-up-right" aria-hidden="true" />
						</a>
					</div>
					<p v-if="page.description" class="pack-page__desc">{{ page.description }}</p>
					<p class="pack-page__label">{{ __("What it reads and changes") }}</p>
					<ul class="pack-page__describe" data-test="page-describe">
						<li v-for="line in page.describe" :key="line">{{ line }}</li>
					</ul>
					<ul v-if="page.missing?.length" class="pack-page__missing">
						<li v-for="line in page.missing" :key="line">{{ line }}</li>
					</ul>
				</div>
			</article>
		</section>

		<section
			v-for="group in itemGroups"
			:key="group.kind"
			class="pack-contents__section"
			:data-test="`section-${group.kind}`"
		>
			<h2 class="pack-contents__title">
				{{ group.label }}<span class="pack-contents__count">{{ group.items.length }}</span>
			</h2>
			<ul class="pack-items">
				<li v-for="item in group.items" :key="item.key" class="pack-items__row">
					<div class="pack-items__text">
						<span class="pack-items__name">{{ item.title }}</span>
						<span v-if="item.description" class="pack-items__desc">{{ item.description }}</span>
					</div>
					<a
						v-if="item.source_url"
						class="pack-contents__link"
						:href="item.source_url"
						target="_blank"
						rel="noopener noreferrer"
						data-test="source-link"
					>
						{{ __("View file") }}<span class="lucide-arrow-up-right" aria-hidden="true" />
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
const itemGroups = computed(() =>
	[
		{ kind: "skills", label: __("Skills") },
		{ kind: "prompts", label: __("Prompts") },
	]
		.map((group) => ({ ...group, items: (props.preview.items || []).filter((item) => item.kind === group.kind) }))
		.filter((group) => group.items.length),
);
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

.pack-contents__link {
	display: inline-flex;
	flex: none;
	align-items: center;
	gap: 2px;
	font-size: 12px;
	color: var(--ql-accent);
	text-decoration: none;
	white-space: nowrap;
}

.pack-contents__link:hover {
	text-decoration: underline;
	text-underline-offset: 2px;
}

.pack-contents__link:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
	border-radius: 4px;
}

.pack-page {
	display: flex;
	flex-wrap: wrap;
	gap: var(--ql-space-4);
	padding: var(--ql-space-4);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-page__preview {
	width: 240px;
	max-width: 100%;
	aspect-ratio: 16 / 10;
	object-fit: cover;
	object-position: top left;
	background: var(--ql-subtle);
	border: 1px solid var(--ql-border);
	border-radius: 10px;
}

.pack-page__body {
	display: flex;
	flex: 1 1 240px;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}

.pack-page__head {
	display: flex;
	flex-wrap: wrap;
	align-items: baseline;
	justify-content: space-between;
	gap: var(--ql-space-2);
}

.pack-page__name {
	margin: 0;
	font-size: 14px;
	font-weight: 600;
	color: var(--ql-text);
}

.pack-page__desc {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.pack-page__label {
	margin: var(--ql-space-2) 0 0;
	font-size: 12px;
	font-weight: 500;
	color: var(--ql-text-muted);
}

.pack-page__describe,
.pack-page__missing {
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin: 0;
	padding-left: 18px;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text);
}

.pack-page__missing {
	margin-top: var(--ql-space-2);
	color: var(--ql-danger);
}

.pack-items {
	margin: 0;
	padding: 0;
	list-style: none;
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-items__row {
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: var(--ql-space-4);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.pack-items__row + .pack-items__row {
	border-top: 1px solid var(--ql-border);
}

.pack-items__text {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.pack-items__name {
	font-size: 14px;
	font-weight: 500;
	color: var(--ql-text);
}

.pack-items__desc {
	max-width: 75ch;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}
</style>
