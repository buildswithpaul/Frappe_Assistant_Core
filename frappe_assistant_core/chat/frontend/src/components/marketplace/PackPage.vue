<template>
	<article class="pack-page">
		<div class="pack-page__gallery">
			<button
				v-if="shown"
				type="button"
				class="pack-page__shot"
				:aria-label="__('Open the screenshot of {0} full size', [page.title])"
				data-test="preview-open"
				@click="fullSize = true"
			>
				<img
					:src="shown"
					:alt="__('Preview of {0}', [page.title])"
					loading="lazy"
					referrerpolicy="no-referrer"
					data-test="page-preview"
				/>
				<span class="pack-page__zoom" aria-hidden="true"><span class="lucide-maximize-2" /></span>
			</button>
			<div v-else class="pack-page__missing-shot" data-test="preview-missing">
				<span class="lucide-image-off" aria-hidden="true" />
				<span>{{ __("The author has not added a preview.") }}</span>
			</div>

			<div v-if="shots.length > 1" class="pack-page__thumbs">
				<button
					v-for="(url, index) in shots"
					:key="url"
					type="button"
					class="pack-page__thumb"
					:aria-pressed="String(index === current)"
					:aria-label="__('Screenshot {0} of {1}', [index + 1, shots.length])"
					data-test="preview-thumb"
					@click="current = index"
				>
					<img :src="url" alt="" loading="lazy" referrerpolicy="no-referrer" />
				</button>
			</div>
		</div>

		<div class="pack-page__body">
			<div class="pack-page__head">
				<h3 class="pack-page__name">{{ page.title }}</h3>
				<a
					v-if="page.source_url"
					class="pack-page__link"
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

		<Dialog v-model:open="fullSize" :title="page.title" size="7xl">
			<template #default>
				<img
					class="pack-page__full"
					:src="shown"
					:alt="__('Preview of {0}', [page.title])"
					referrerpolicy="no-referrer"
					data-test="preview-full"
				/>
			</template>
		</Dialog>
	</article>
</template>

<script setup>
import { computed, ref } from "vue";
import { Dialog } from "frappe-ui";
import { __ } from "@/utils/i18n";

// One page of a pack: its screenshots large enough to judge, then what it reads and changes.
const props = defineProps({
	page: { type: Object, required: true },
});

const current = ref(0);
const fullSize = ref(false);
const shots = computed(() => props.page.preview_urls || []);
const shown = computed(() => shots.value[current.value] || "");
</script>

<style scoped>
.pack-page {
	display: grid;
	grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
	gap: var(--ql-space-6);
	padding: var(--ql-space-4);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-page__gallery {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-2);
	min-width: 0;
}

.pack-page__shot {
	position: relative;
	display: block;
	padding: 0;
	overflow: hidden;
	background: var(--ql-subtle);
	border: 1px solid var(--ql-border);
	border-radius: 10px;
	cursor: zoom-in;
}

.pack-page__shot img {
	display: block;
	width: 100%;
	aspect-ratio: 16 / 10;
	object-fit: cover;
	object-position: top left;
}

.pack-page__zoom {
	position: absolute;
	right: var(--ql-space-2);
	bottom: var(--ql-space-2);
	display: inline-flex;
	align-items: center;
	justify-content: center;
	width: 28px;
	height: 28px;
	font-size: 14px;
	color: var(--ql-text);
	background: color-mix(in srgb, var(--ql-surface) 88%, transparent);
	border: 1px solid var(--ql-border);
	border-radius: 8px;
	opacity: 0;
	transition: opacity 0.15s ease;
}

.pack-page__shot:hover .pack-page__zoom,
.pack-page__shot:focus-visible .pack-page__zoom {
	opacity: 1;
}

.pack-page__shot:focus-visible,
.pack-page__thumb:focus-visible,
.pack-page__link:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.pack-page__missing-shot {
	display: flex;
	flex-direction: column;
	align-items: center;
	justify-content: center;
	gap: var(--ql-space-2);
	aspect-ratio: 16 / 10;
	font-size: 13px;
	color: var(--ql-text-muted);
	background: var(--ql-subtle);
	border: 1px dashed var(--ql-border);
	border-radius: 10px;
}

.pack-page__missing-shot .lucide-image-off {
	font-size: 22px;
}

.pack-page__thumbs {
	display: flex;
	gap: var(--ql-space-2);
}

.pack-page__thumb {
	width: 72px;
	padding: 0;
	overflow: hidden;
	background: var(--ql-subtle);
	border: 1px solid var(--ql-border);
	border-radius: 6px;
	cursor: pointer;
	opacity: 0.7;
	transition:
		opacity 0.15s ease,
		border-color 0.15s ease;
}

.pack-page__thumb:hover {
	opacity: 1;
}

.pack-page__thumb[aria-pressed="true"] {
	border-color: var(--ql-accent);
	opacity: 1;
}

.pack-page__thumb img {
	display: block;
	width: 100%;
	aspect-ratio: 16 / 10;
	object-fit: cover;
	object-position: top left;
}

.pack-page__body {
	display: flex;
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
	font-size: 15px;
	font-weight: 600;
	color: var(--ql-text);
}

.pack-page__link {
	display: inline-flex;
	align-items: center;
	gap: 2px;
	font-size: 12px;
	color: var(--ql-accent);
	text-decoration: none;
	white-space: nowrap;
	border-radius: 4px;
}

.pack-page__link:hover {
	text-decoration: underline;
	text-underline-offset: 2px;
}

.pack-page__desc {
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.pack-page__label {
	margin: var(--ql-space-3) 0 0;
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

.pack-page__full {
	display: block;
	width: 100%;
	height: auto;
	border: 1px solid var(--ql-border);
	border-radius: 8px;
}

@media (max-width: 720px) {
	.pack-page {
		grid-template-columns: minmax(0, 1fr);
		gap: var(--ql-space-4);
	}
}
</style>
