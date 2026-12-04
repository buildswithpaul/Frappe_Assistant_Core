<template>
	<div class="approval-preview">
		<component :is="body.component" v-if="body" v-bind="body.props" />

		<div v-if="hasMoreFields" class="preview-fields">
			<Button
				class="preview-fields-toggle"
				variant="ghost"
				size="xs"
				data-test="preview-show-fields"
				:aria-expanded="String(showFields)"
				@click="showFields = !showFields"
			>
				{{ showFields ? __("Hide fields") : __("Show all fields") }}
			</Button>
		</div>
		<ApprovalDetails v-if="showFields" :block="block" expanded @blocking="emit('blocking', $event)" />
	</div>
</template>

<script setup>
// A preview-first body (approval-cards spec §5.2): the message, event, record or change itself,
// with the call's every field one click away under it.
import { computed, onMounted, ref } from "vue";
import { __ } from "@/utils/i18n";
import { Button } from "@/ui/fui";
import ApprovalDetails from "../ApprovalDetails.vue";
import { headlineKeys } from "../approvalHeadline";
import { flattenInput } from "../helpers";
import BatchChanges from "./BatchChanges.vue";
import DeletePreview from "./DeletePreview.vue";
import EventPreview from "./EventPreview.vue";
import MessagePreview from "./MessagePreview.vue";
import UpdatePreview from "./UpdatePreview.vue";
import { deleteTile } from "./deleteTile";
import { eventView } from "./eventView";
import { appPresentation } from "./presenters";
import { messageDraft } from "./previewKind";
import { reasonField } from "@/utils/toolNames";
import { changeRows, updateChanges } from "./updateChanges";
import { useRecordPreview } from "./useRecordPreview";

const props = defineProps({
	block: { type: Object, required: true },
	// previewKind(block): 'message' | 'event' | 'delete' | 'update'.
	kind: { type: String, required: true },
});
// The field list, once open, may load code the user must see before approving (ApprovalDetails).
const emit = defineEmits(["blocking"]);
// ApprovalCard loads this lazily and keeps Approve off until it has shown the preview.
onMounted(() => emit("blocking", false));

const showFields = ref(false);
const APP_BODIES = { rows: UpdatePreview, delete: DeletePreview, batch: BatchChanges };
const { record } = useRecordPreview(
	() => props.block,
	() => props.kind,
);

// Each kind's component and its props. A delete or update shows the call's own names and values
// until the record loads, and keeps them when it can't be read.
const body = computed(() => {
	const { block, kind } = props;
	if (kind === "message") return { component: MessagePreview, props: messageDraft(block.input) };
	if (kind === "event") return { component: EventPreview, props: eventView(block.input) };
	if (kind === "delete") return { component: DeletePreview, props: deleteTile(block, record.value) };
	if (kind === "app") {
		const shown = appPresentation(block)?.body;
		return shown ? { component: APP_BODIES[shown.component], props: shown.props } : null;
	}
	if (kind === "update") {
		return { component: UpdatePreview, props: { rows: changeRows(updateChanges(block.input) || [], record.value?.values) } };
	}
	return null;
});

// An update's preview already shows every field it writes; a delete that names only its record
// has nothing more to open.
const hasMoreFields = computed(() => {
	if (props.kind === "update" || !props.block.input) return false;
	const named = headlineKeys(props.block);
	// An app's field list shows its call as sent (ApprovalDetails), nested objects included.
	const shown = reasonField(props.block, "app_tool") ? props.block.input : flattenInput(props.block.input);
	return Object.keys(shown).some((key) => !named.includes(key));
});
</script>

<style scoped>
.preview-fields {
	padding: 0 16px 12px;
}
</style>
