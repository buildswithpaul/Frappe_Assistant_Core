<template>
	<section :class="['other-apps', FUI_SCOPE]" data-test="other-apps">
		<h3 class="other-apps-title">{{ __("Other Frappe apps") }}</h3>
		<p class="other-apps-text">
			{{ __("Show the FACO widget inside these apps as well as Desk. Only System Users with FAC access see it.") }}
		</p>

		<p v-if="loading" class="other-apps-text" data-test="other-apps-loading">{{ __("Loading...") }}</p>

		<div v-else-if="failed" class="other-apps-error" role="alert" data-test="other-apps-error">
			<span>{{ __("Could not load the apps.") }}</span>
			<Button variant="subtle" size="sm" data-test="other-apps-retry" @click="load">{{ __("Retry") }}</Button>
		</div>

		<p v-else-if="!apps.length" class="other-apps-text" data-test="other-apps-empty">
			{{ __("No other Frappe app that can show the widget is installed on this site.") }}
		</p>

		<ul v-else class="other-apps-list">
			<li v-for="app in apps" :key="app.app" class="other-apps-row" :data-test="`other-app-${app.app}`">
				<div class="other-apps-name">
					<span class="other-apps-label">{{ __(app.title) }}</span>
					<code class="other-apps-route">{{ app.route }}</code>
				</div>
				<Switch
					:model-value="app.enabled"
					:disabled="saving === app.app"
					:aria-label="__('Show the widget in {0}', [__(app.title)])"
					data-test="other-app-switch"
					@update:model-value="(on) => toggle(app, on)"
				/>
			</li>
		</ul>
	</section>
</template>

<script setup>
import { onMounted, ref } from "vue";
import { Button, Switch } from "frappe-ui";
import { api } from "@/api/client";
import { FUI_SCOPE } from "@/constants/frappeUiScope";
import { useToast } from "@/composables/useToast";
import "@/styles/fui.js";
import { __ } from "@/utils/i18n";

const { showError, showSuccess } = useToast();

const apps = ref([]);
const loading = ref(true);
const failed = ref(false);
const saving = ref(null);

async function load() {
	loading.value = true;
	failed.value = false;
	try {
		apps.value = (await api.embedApps.list()) || [];
	} catch {
		failed.value = true;
	} finally {
		loading.value = false;
	}
}

async function toggle(app, enabled) {
	saving.value = app.app;
	try {
		await api.embedApps.setEnabled(app.app, enabled);
		app.enabled = enabled;
		showSuccess(enabled ? __("Widget shown in {0}", [__(app.title)]) : __("Widget hidden in {0}", [__(app.title)]));
	} catch (e) {
		showError(e?.message || __("Could not change {0}.", [__(app.title)]));
	} finally {
		saving.value = null;
	}
}

onMounted(load);
</script>

<style scoped>
.other-apps {
	display: flex;
	flex-direction: column;
	gap: 8px;
	padding: 24px;
	margin-bottom: 24px;
	border: 1px solid var(--ql-border);
	border-radius: 12px;
	background: var(--ql-surface);
}

.other-apps-title {
	margin: 0;
	font-size: 1rem;
	font-weight: 600;
	color: var(--ql-text);
}

.other-apps-text {
	margin: 0;
	font-size: 0.8125rem;
	color: var(--ql-text-muted);
}

.other-apps-error {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	align-items: center;
	font-size: 0.8125rem;
	color: var(--ql-danger);
}

.other-apps-list {
	display: flex;
	flex-direction: column;
	margin: 4px 0 0;
	padding: 0;
	list-style: none;
}

.other-apps-row {
	display: flex;
	gap: 12px;
	align-items: center;
	justify-content: space-between;
	padding: 10px 0;
	border-top: 1px solid var(--ql-border);
}

.other-apps-name {
	display: flex;
	flex-wrap: wrap;
	gap: 4px 8px;
	align-items: baseline;
	min-width: 0;
}

.other-apps-label {
	font-size: 0.875rem;
	font-weight: 500;
	color: var(--ql-text);
}

.other-apps-route {
	font-family: var(--ql-font-mono);
	font-size: 0.75rem;
	color: var(--ql-text-muted);
}

@media (max-width: 480px) {
	.other-apps {
		padding: 16px;
	}
}
</style>
