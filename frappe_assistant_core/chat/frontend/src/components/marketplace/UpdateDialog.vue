<template>
	<Dialog :open="open" :title="title" size="lg" @update:open="(value) => !value && emit('cancel')">
		<template #default>
			<div v-if="preview" class="move">
				<p class="move__versions">{{ __("From {0} to {1}", [preview.from_version || "—", preview.to_version || "—"]) }}</p>

				<p v-if="preview.refusal" class="move__refusal" role="alert">{{ preview.refusal }}</p>

				<div v-if="preview.widens" class="move__widens" data-test="widening">
					<p v-if="mode === 'rollback'">{{ __("This rollback lets a page do more than before:") }}</p>
					<p v-else>{{ __("This update lets a page do more than before:") }}</p>
					<div v-for="page in preview.widened_pages" :key="page.slug" class="move__page">
						<strong>{{ page.title }}</strong>
						<span v-if="page.new" class="move__new">{{ __("new page") }}</span>
						<ul>
							<li v-for="line in page.describe" :key="line" data-test="widened-line">{{ line }}</li>
						</ul>
					</div>
				</div>

				<ul class="move__changes">
					<li v-if="preview.added?.length">{{ __("Adds: {0}", [preview.added.join(", ")]) }}</li>
					<li v-if="preview.changed?.length">{{ __("Changes: {0}", [preview.changed.join(", ")]) }}</li>
					<li v-if="preview.removed?.length">{{ __("Removes: {0}", [preview.removed.join(", ")]) }}</li>
					<li v-if="preview.opted_out?.length">
						{{ __("Leaves out pages deleted on this site: {0}", [preview.opted_out.join(", ")]) }}
					</li>
				</ul>
			</div>
		</template>
		<template #actions>
			<div class="move__actions">
				<Button variant="subtle" @click="emit('cancel')">{{ __("Cancel") }}</Button>
				<Button variant="solid" :loading="busy" :disabled="!canConfirm" data-test="update-confirm" @click="confirm">
					{{ confirmLabel }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { computed } from "vue";
import { Button, Dialog } from "frappe-ui";
import { __ } from "@/utils/i18n";

const props = defineProps({
	open: { type: Boolean, default: false },
	// preview_update's or preview_rollback's answer.
	preview: { type: Object, default: null },
	mode: { type: String, default: "update", validator: (v) => ["update", "rollback"].includes(v) },
	busy: { type: Boolean, default: false },
});
const emit = defineEmits(["confirm", "cancel"]);

const title = computed(() => (props.mode === "rollback" ? __("Roll back this pack?") : __("Update this pack?")));
const confirmLabel = computed(() => (props.mode === "rollback" ? __("Roll back") : __("Update")));
const canConfirm = computed(() => Boolean(props.preview) && !props.preview.refusal && !props.busy);

function confirm() {
	if (canConfirm.value) emit("confirm");
}
</script>

<style scoped>
.move {
	display: flex;
	flex-direction: column;
	gap: 12px;
	font-size: 13px;
	color: var(--ql-text);
}
.move__versions {
	margin: 0;
	color: var(--ql-text-secondary);
}
.move__refusal {
	margin: 0;
	color: var(--ql-danger);
}
.move__widens {
	padding: 10px 12px;
	background: var(--ql-gold-soft);
	border-radius: var(--ql-radius-md);
}
.move__widens > p {
	margin: 0 0 6px;
	font-weight: 600;
}
.move__page + .move__page {
	margin-top: 6px;
}
.move__new {
	margin-left: 6px;
	font-size: 11px;
	color: var(--ql-text-muted);
}
.move__widens ul,
.move__changes {
	margin: 0;
	padding-left: 18px;
}
.move__actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}
</style>
