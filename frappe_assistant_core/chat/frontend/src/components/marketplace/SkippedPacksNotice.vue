<template>
	<section class="skipped-packs" data-test="skipped-packs" role="status">
		<p class="skipped-packs__lead">
			{{ __("These packs from FAC Cloud could not be installed. Each one says why; install it here once that no longer applies.") }}
		</p>
		<ul class="skipped-packs__list">
			<li v-for="notice in notices" :key="notice.pack_id" data-test="skipped-pack">
				<div class="skipped-packs__head">
					<strong>{{ notice.title }}</strong>
					<button
						v-if="notice.pack"
						type="button"
						class="skipped-packs__open"
						data-test="skipped-pack-open"
						@click="emit('open', notice.pack)"
					>
						{{ __("Open pack") }}
					</button>
				</div>
				<ul class="skipped-packs__missing">
					<li v-for="line in notice.missing" :key="line">{{ line }}</li>
				</ul>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { __ } from "@/utils/i18n";

defineProps({
	// [{ pack_id, title, missing: [sentence], pack: catalogue row name or null }]
	notices: { type: Array, required: true },
});
const emit = defineEmits(["open"]);
</script>

<style scoped>
.skipped-packs {
	padding: 10px 12px;
	font-size: 13px;
	color: var(--ql-text);
	background: var(--ql-surface-muted, var(--ql-surface));
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
}
.skipped-packs__lead {
	margin: 0 0 6px;
}
.skipped-packs__list {
	display: flex;
	flex-direction: column;
	gap: 6px;
	margin: 0;
	padding: 0;
	list-style: none;
}
.skipped-packs__head {
	display: flex;
	align-items: baseline;
	gap: 8px;
}
.skipped-packs__open {
	padding: 0;
	font-size: 12px;
	color: var(--ql-accent, inherit);
	text-decoration: underline;
	background: none;
	border: 0;
	cursor: pointer;
}
.skipped-packs__missing {
	margin: 2px 0 0;
	padding-left: 18px;
	color: var(--ql-text-muted);
}
</style>
