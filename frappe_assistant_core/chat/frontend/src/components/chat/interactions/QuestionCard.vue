<template>
	<!-- single_select (pill buttons) -->
	<div v-if="interactionType === 'single_select'" :class="[FUI_SCOPE, 'question-block']">
		<div class="question-text" v-html="questionHtml"></div>
		<div v-if="block.description" class="question-description" v-html="descriptionHtml"></div>
		<div class="option-pills">
			<Button
				v-for="option in block.options"
				:key="option"
				class="pill"
				:class="{ selected: picked === option }"
				:variant="picked === option ? 'solid' : 'subtle'"
				:aria-pressed="picked === option"
				:disabled="locked"
				@click="respond(option)"
			>
				{{ option }}
			</Button>
			<!-- Free-text escape hatch: none of the canned options may fit, so let
			     the user type their own answer instead of being forced to send a
			     label like "Something else — I'll type the exact dates" verbatim. -->
			<Button
				class="pill pill-custom"
				variant="outline"
				:disabled="locked"
				@click="showCustom = true"
			>
				<!-- The pencil PageWritePrompt uses: this pill writes an answer rather than picking one. -->
				<template #prefix>
					<svg class="pill-custom-icon" viewBox="0 0 24 24" aria-hidden="true">
						<path d="M12 20h9" />
						<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
					</svg>
				</template>
				{{ __("Type a different answer") }}
			</Button>
		</div>
		<div v-if="showCustom" class="text-input-row custom-input-row">
			<TextInput
				ref="customInputEl"
				v-model="textValue"
				class="text-field"
				:disabled="locked"
				:placeholder="block.placeholder || __('Type your answer…')"
				@keydown.enter="sendText"
			/>
			<Button
				class="ql-btn-approve send-btn"
				variant="solid"
				theme="gray"
				:disabled="!textValue.trim() || locked"
				@click="sendText"
			>
				{{ sendLabel }}
			</Button>
		</div>
	</div>

	<!-- multi_select (checkboxes) -->
	<div v-else-if="interactionType === 'multi_select'" :class="[FUI_SCOPE, 'question-block']">
		<div class="question-text" v-html="questionHtml"></div>
		<div v-if="block.description" class="question-description" v-html="descriptionHtml"></div>
		<div class="multi-options">
			<Checkbox
				v-for="option in block.options"
				:key="option"
				class="multi-item"
				:class="{ selected: selectedOptions.includes(option) }"
				:label="option"
				:value="option"
				:model-value="selectedOptions.includes(option)"
				:disabled="locked"
				@update:model-value="toggleOption(option, $event)"
			/>
		</div>
		<Button
			class="ql-btn-approve submit-btn"
			variant="solid"
			theme="gray"
			:disabled="selectedOptions.length === 0 || locked"
			@click="respond([...selectedOptions])"
		>
			{{ multiLabel }}
		</Button>
	</div>

	<!-- confirm (yes/no) -->
	<div v-else-if="interactionType === 'confirm'" :class="[FUI_SCOPE, 'question-block']">
		<div class="question-text" v-html="questionHtml"></div>
		<div v-if="block.description" class="question-description" v-html="descriptionHtml"></div>
		<div class="confirm-actions">
			<Button
				:class="[mode === 'group' ? 'pill' : 'ql-btn-reject', { selected: picked === 'no' }]"
				:variant="mode === 'group' && picked === 'no' ? 'solid' : 'subtle'"
				:aria-pressed="picked === 'no'"
				:disabled="locked"
				@click="respond('no')"
			>
				{{ __("No") }}
			</Button>
			<!-- In a group, Yes and No look alike: a filled Yes would read as already chosen. -->
			<Button
				:class="[mode === 'group' ? 'pill' : 'ql-btn-approve', { selected: picked === 'yes' }]"
				:variant="mode !== 'group' || picked === 'yes' ? 'solid' : 'subtle'"
				theme="gray"
				:aria-pressed="picked === 'yes'"
				:disabled="locked"
				@click="respond('yes')"
			>
				{{ __("Yes") }}
			</Button>
		</div>
	</div>

	<!-- text_input -->
	<div v-else-if="interactionType === 'text_input'" :class="[FUI_SCOPE, 'question-block']">
		<div class="question-text" v-html="questionHtml"></div>
		<div v-if="block.description" class="question-description" v-html="descriptionHtml"></div>
		<div class="text-input-row">
			<TextInput
				v-model="textValue"
				class="text-field"
				:disabled="locked"
				:placeholder="block.placeholder || __('Type your answer…')"
				@keydown.enter="sendText"
			/>
			<Button
				class="ql-btn-approve send-btn"
				variant="solid"
				theme="gray"
				:disabled="!textValue.trim() || locked"
				@click="sendText"
			>
				{{ sendLabel }}
			</Button>
		</div>
	</div>
</template>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { renderMarkdown } from "@/utils/markdown";
import { __ } from "@/utils/i18n";
import { Button, Checkbox, TextInput } from "@/ui/fui";
import { useDecisionClaim } from "./useDecisionClaim";

const props = defineProps({
	block: { type: Object, required: true },
	interactionType: { type: String, required: true },
	submitting: { type: Boolean, default: false },
	// "group": one question inside a QuestionGroupCard, where an answer is a draft until
	// the group is sent, so the buttons read "Done".
	mode: { type: String, default: "single" },
	// The answer to show selected when a grouped question is reopened with Change.
	initialAnswer: { type: [String, Array], default: null },
});
const emit = defineEmits(["respond"]);

// Answered (a decision is recorded) or being sent: the card takes no more input.
const locked = computed(() => props.submitting || Boolean(props.block.decision));

// The agent writes questions in markdown; renderMarkdown sanitises the HTML.
const questionHtml = computed(() => renderMarkdown(String(props.block.question ?? "")));
const descriptionHtml = computed(() => renderMarkdown(String(props.block.description ?? "")));

const startAnswer = props.initialAnswer ?? props.block.decision?.response ?? null;
const isCannedOption = (answer) => (props.block.options || []).includes(answer);

// The answer the user picked stays marked, so a locked card still shows what was chosen.
const picked = ref(typeof startAnswer === "string" ? startAnswer : null);
const selectedOptions = ref(Array.isArray(startAnswer) ? [...startAnswer] : []);
const textValue = ref(typeof startAnswer === "string" && !isCannedOption(startAnswer) ? startAnswer : "");

const sendLabel = computed(() => (props.mode === "group" ? __("Done") : __("Send")));
const multiLabel = computed(() => {
	if (props.mode === "group") return __("Done");
	const count = selectedOptions.value.length;
	return count ? __("Submit ({0})", [count]) : __("Submit");
});

const claimDecision = useDecisionClaim();
// Two clicks in one tick land before the parent re-renders `submitting`; only the first answers.
function respond(answer) {
	if (!claimDecision()) return;
	picked.value = typeof answer === "string" ? answer : null;
	emit("respond", answer);
}

function sendText() {
	const answer = textValue.value.trim();
	if (!locked.value && answer) respond(answer);
}

function toggleOption(option, checked) {
	selectedOptions.value = checked
		? [...selectedOptions.value, option]
		: selectedOptions.value.filter((o) => o !== option);
}

// single_select free-text escape hatch, open when the answer being changed was typed.
const showCustom = ref(
	props.interactionType === "single_select" && typeof startAnswer === "string" && !isCannedOption(startAnswer),
);
const customInputEl = ref(null);
watch(showCustom, (open) => {
	if (open) nextTick(() => customInputEl.value?.focus());
});
</script>

<style scoped>
.question-block {
	margin: 6px 0;
	padding: 4px 0;
}

.question-text {
	font-size: 15px;
	font-weight: 500;
	color: var(--ql-text);
	line-height: 1.5;
	margin-bottom: 4px;
}

.question-text :deep(p),
.question-description :deep(p) {
	margin: 0;
}

.question-text :deep(p + p),
.question-description :deep(p + p) {
	margin-top: 6px;
}

.question-description {
	font-size: 13px;
	color: var(--ql-text-secondary);
	margin-bottom: 10px;
	line-height: 1.5;
}

.option-pills {
	display: flex;
	flex-wrap: wrap;
	gap: 6px;
	margin-top: 8px;
}

/* The picked answer (an option, or Yes/No) keeps a solid Button's fill while the card is locked: a
   disabled frappe-ui Button would otherwise fade to the same grey as the answers not chosen. */
.pill.selected:disabled,
.confirm-actions .selected:disabled {
	background: var(--surface-gray-10);
	color: var(--ink-base);
}

/* A long option wraps inside the card: a Button keeps its label on one line and never shrinks, so on
   a phone or in the widget the label ran past the card's edge, cut off. */
.option-pills .pill {
	max-width: 100%;
	height: auto;
	min-height: 28px;
	padding-block: 4px;
}

.option-pills .pill :deep(.truncate) {
	white-space: normal;
	text-align: start;
}

/* Write your own: dashed, with a pencil, so it never passes for one of the canned answers. */
.option-pills .pill-custom {
	border-style: dashed;
	border-color: var(--outline-gray-4);
}

.pill-custom-icon {
	width: 14px;
	height: 14px;
	fill: none;
	stroke: currentColor;
	stroke-width: 1.8;
	stroke-linecap: round;
	stroke-linejoin: round;
}

.pill.selected::before {
	content: "✓ ";
}

.custom-input-row {
	margin-top: 8px;
}

.multi-options {
	display: flex;
	flex-direction: column;
	gap: 2px;
	margin-top: 6px;
}

.multi-item {
	display: flex;
	padding: 6px 8px;
	border-radius: 6px;
	transition: background 0.1s ease;
}

.multi-item:hover {
	background: var(--ql-subtle);
}

.multi-item.selected {
	background: var(--ql-accent-soft);
}

.submit-btn {
	margin-top: 10px;
	align-self: flex-start;
}

.confirm-actions {
	display: flex;
	gap: 8px;
	margin-top: 8px;
}

.text-input-row {
	display: flex;
	gap: 6px;
	margin-top: 8px;
}

.text-field {
	flex: 1;
}

/* Send sits beside the input, so the narrow-card full-width rule for .ql-btn-approve must not
   apply. The extra class outranks that rule in decisionButtons.css. */
.ql-btn-approve.send-btn {
	width: auto;
}
</style>

<style scoped src="./decisionButtons.css"></style>
