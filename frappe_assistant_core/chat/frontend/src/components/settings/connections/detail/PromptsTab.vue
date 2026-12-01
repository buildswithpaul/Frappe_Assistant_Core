<template>
	<section class="prompts-tab" data-test="prompts-tab">
		<div v-if="reauthNeeded" class="prompts-tab__reauth" data-test="reauth-prompt">
			<p class="prompts-tab__notice">
				Reconnect {{ connection.server_name }} to see its prompts — its access has expired.
			</p>
			<button
				type="button"
				class="prompts-tab__try"
				data-test="reauth-reconnect"
				@click="$emit('reconnect', connection.server_name)"
			>
				Reconnect
			</button>
		</div>
		<p v-else-if="!prompts.length && loading" class="prompts-tab__notice" data-test="loading">
			Loading prompts…
		</p>
		<div v-else-if="!prompts.length && templateStore.error" data-test="error">
			<p class="prompts-tab__notice">Couldn't load prompts: {{ templateStore.error }}</p>
			<button type="button" class="prompts-tab__try" data-test="retry" @click="load">Retry</button>
		</div>
		<p v-else-if="!prompts.length" class="prompts-tab__notice" data-test="empty">
			{{ connection.server_name }} offers no prompts.
		</p>
		<ul v-else class="prompts-tab__list">
			<li v-for="prompt in prompts" :key="prompt.name" class="prompts-tab__row" data-test="prompt-row">
				<div class="prompts-tab__identity">
					<span class="prompts-tab__name">{{ promptLabel(prompt) }}</span>
					<span v-if="prompt.description" class="prompts-tab__description">
						{{ prompt.description }}
					</span>
					<span v-if="prompt.arguments?.length" class="prompts-tab__args" data-test="prompt-args">
						{{ prompt.arguments.map((a) => a.name).join(", ") }}
					</span>
				</div>
				<button type="button" class="prompts-tab__try" data-test="try" @click="tryPrompt(prompt)">
					Try
				</button>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useTemplateStore } from "@/stores/templateStore";
import { promptLabel } from "@/utils/promptLabel";
import { PLATFORM_SERVER } from "@/components/chat/slashGroups";
import { needsReauth } from "./connectionStatus";

const props = defineProps({
	connection: { type: Object, required: true },
});

defineEmits(["reconnect"]);

const router = useRouter();
const templateStore = useTemplateStore();

// AR sets `server` on every server prompt, so this never shows another
// server's (or a built-in) template. On the managed connection AR replaces the
// site's FAC core prompts with its platform copies (server "platform", is_core),
// which the connection's prompt count still includes.
const isSitePrompt = (t) =>
	t.server === props.connection.server_name ||
	(Boolean(props.connection.managed) && t.server === PLATFORM_SERVER && Boolean(t.is_core));

const prompts = computed(() => templateStore.templates.filter(isSitePrompt));

// Templates are fetched lazily: until the first fetch settles an empty list
// means "not loaded yet", not "no prompts".
const fetched = ref(templateStore.templates.length > 0);
const loading = computed(() => !fetched.value || templateStore.isLoading);
const reauthNeeded = computed(() => needsReauth(props.connection));

async function load() {
	await templateStore.loadTemplates();
	fetched.value = true;
}

onMounted(() => {
	if (!fetched.value) load();
});

function tryPrompt(prompt) {
	router.push({ path: "/", query: { template: prompt.name } });
}
</script>

<style scoped>
.prompts-tab__notice {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.prompts-tab__reauth {
	display: flex;
	align-items: center;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
	background: var(--ql-subtle);
}

.prompts-tab__list {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-md);
}

.prompts-tab__row {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: var(--ql-space-3);
	padding: var(--ql-space-3) var(--ql-space-4);
}

.prompts-tab__row + .prompts-tab__row {
	border-top: 1px solid var(--ql-border);
}

.prompts-tab__identity {
	display: flex;
	flex-direction: column;
	gap: 2px;
	min-width: 0;
}

.prompts-tab__name {
	font-size: 0.875rem;
	color: var(--ql-text);
}

.prompts-tab__description,
.prompts-tab__args {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

.prompts-tab__try {
	flex-shrink: 0;
	padding: 6px 12px;
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
	background: transparent;
	font: inherit;
	font-size: 0.8125rem;
	color: var(--ql-text);
	cursor: pointer;
}
</style>
