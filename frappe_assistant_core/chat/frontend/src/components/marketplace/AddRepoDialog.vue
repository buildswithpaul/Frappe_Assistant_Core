<template>
	<Dialog :open="open" :title="__('Add a repo')" size="lg" @update:open="(value) => !value && emit('cancel')">
		<template #default>
			<div class="add-repo">
				<p class="add-repo__warning" data-test="add-repo-warning">
					{{ __("Packs from this repo will run on your site with the access their pages declare. Add only repos you trust, and read a pack before you install it.") }}
				</p>
				<label class="add-repo__field">
					<span>{{ __("Repository URL") }}</span>
					<input
						v-model="url"
						class="add-repo__input"
						type="url"
						placeholder="https://github.com/owner/repo"
						data-test="add-repo-url"
					/>
				</label>
				<label class="add-repo__field">
					<span>{{ __("Branch or tag (optional)") }}</span>
					<input v-model="ref_" class="add-repo__input" type="text" data-test="add-repo-ref" />
				</label>
			</div>
		</template>
		<template #actions>
			<div class="add-repo__actions">
				<Button variant="subtle" @click="emit('cancel')">{{ __("Cancel") }}</Button>
				<Button variant="solid" :loading="busy" :disabled="!url.trim()" data-test="add-repo-confirm" @click="submit">
					{{ __("Add repo") }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { ref, watch } from "vue";
import { Button, Dialog } from "frappe-ui";
import { __ } from "@/utils/i18n";

const props = defineProps({
	open: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
});
const emit = defineEmits(["add", "cancel"]);

const url = ref("");
const ref_ = ref("");

watch(
	() => props.open,
	(open) => {
		if (open) {
			url.value = "";
			ref_.value = "";
		}
	}
);

function submit() {
	if (!url.value.trim()) return;
	emit("add", { url: url.value.trim(), ref: ref_.value.trim() });
}
</script>

<style scoped>
.add-repo {
	display: flex;
	flex-direction: column;
	gap: 12px;
}
.add-repo__warning {
	margin: 0;
	padding: 10px 12px;
	font-size: 13px;
	color: var(--ql-text);
	background: var(--ql-gold-soft);
	border-radius: var(--ql-radius-md);
}
.add-repo__field {
	display: flex;
	flex-direction: column;
	gap: 4px;
	font-size: 13px;
	color: var(--ql-text-secondary);
}
.add-repo__input {
	padding: 6px 10px;
	font-size: 14px;
	color: var(--ql-text);
	background: var(--ql-bg);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
}
.add-repo__actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}
</style>
