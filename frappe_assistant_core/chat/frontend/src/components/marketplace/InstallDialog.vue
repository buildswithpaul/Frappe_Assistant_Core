<template>
	<Dialog :open="open" :title="__('Install {0}', [preview?.title || ''])" size="xl" @update:open="(value) => !value && emit('cancel')">
		<template #default>
			<div v-if="preview" class="install">
				<dl class="install__facts">
					<div><dt>{{ __("Author") }}</dt><dd>{{ preview.author || "—" }}</dd></div>
					<div><dt>{{ __("Repo") }}</dt><dd class="install__wrap">{{ preview.repo_url }}</dd></div>
					<div><dt>{{ __("Version") }}</dt><dd>{{ preview.version || "—" }}</dd></div>
					<div><dt>{{ __("Commit") }}</dt><dd class="install__mono">{{ shortCommit }}</dd></div>
					<div v-if="preview.min_fac_version"><dt>{{ __("Needs FAC") }}</dt><dd>{{ preview.min_fac_version }}</dd></div>
				</dl>

				<div v-if="refusals.length" class="install__missing" role="alert">
					<p>{{ __("This pack cannot be installed on this site:") }}</p>
					<ul>
						<li v-for="line in refusals" :key="line" data-test="missing-line">{{ line }}</li>
					</ul>
				</div>

				<section v-if="preview.items?.length" class="install__section">
					<h4>{{ __("What it adds") }}</h4>
					<ul class="install__items">
						<li v-for="item in preview.items" :key="`${item.kind}-${item.key}`">
							{{ item.title }} <span class="install__kind">{{ item.kind }}</span>
							<span v-if="item.clash" class="install__clash">{{ __("already exists here, will be skipped") }}</span>
						</li>
					</ul>
				</section>

				<section v-for="page in preview.pages" :key="page.slug" class="install__section">
					<h4>{{ page.title }}</h4>
					<ul class="install__describe">
						<li v-for="line in page.describe" :key="line">{{ line }}</li>
					</ul>
					<label class="install__roles">
						<span>{{ __("Roles that can open this page (comma separated)") }}</span>
						<input v-model="roles[page.slug]" type="text" class="install__input" :data-test="`roles-${page.slug}`" />
					</label>
				</section>
			</div>
		</template>
		<template #actions>
			<div class="install__actions">
				<Button variant="subtle" @click="emit('cancel')">{{ __("Cancel") }}</Button>
				<Button variant="solid" :loading="busy" :disabled="!canInstall" data-test="install-confirm" @click="submit">
					{{ __("Install") }}
				</Button>
			</div>
		</template>
	</Dialog>
</template>

<script setup>
import { computed, ref, watch } from "vue";
import { Button, Dialog } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { parseRoles } from "./packFormat";

const props = defineProps({
	open: { type: Boolean, default: false },
	// preview_install's answer.
	preview: { type: Object, default: null },
	busy: { type: Boolean, default: false },
});
const emit = defineEmits(["install", "cancel"]);

const roles = ref({});

watch(
	() => props.preview,
	(preview) => {
		roles.value = Object.fromEntries(
			(preview?.pages || []).map((page) => [page.slug, (page.suggested_roles_here || []).join(", ")])
		);
	},
	{ immediate: true }
);

// `missing` already holds the pack's and every page's missing requirements, each once.
const refusals = computed(() => {
	const p = props.preview;
	if (!p) return [];
	return [
		...(p.blocked ? [p.block_reason || __("Blocked by the marketplace.")] : []),
		...(p.invalid_reason ? [p.invalid_reason] : []),
		...(p.read_scope_problems || []),
		...(p.missing || []),
	];
});
const canInstall = computed(() => Boolean(props.preview) && !refusals.value.length && !props.busy);
const shortCommit = computed(() => (props.preview?.commit || "").slice(0, 12));

function submit() {
	if (!canInstall.value) return;
	emit("install", Object.fromEntries(Object.entries(roles.value).map(([slug, text]) => [slug, parseRoles(text)])));
}
</script>

<style scoped>
.install {
	display: flex;
	flex-direction: column;
	gap: 14px;
	color: var(--ql-text);
	font-size: 13px;
}
.install__facts {
	display: grid;
	grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
	gap: 8px 16px;
	margin: 0;
}
.install__facts dt {
	font-size: 11px;
	color: var(--ql-text-muted);
}
.install__facts dd {
	margin: 0;
}
.install__wrap {
	overflow-wrap: anywhere;
}
.install__mono {
	font-family: var(--ql-font-mono);
}
.install__missing {
	padding: 10px 12px;
	color: var(--ql-danger);
	border: 1px solid var(--ql-danger);
	border-radius: var(--ql-radius-md);
}
.install__missing p {
	margin: 0 0 4px;
	font-weight: 600;
}
.install__missing ul,
.install__describe,
.install__items {
	margin: 0;
	padding-left: 18px;
}
.install__section h4 {
	margin: 0 0 4px;
	font-size: 13px;
	font-weight: 600;
}
.install__kind {
	font-size: 11px;
	color: var(--ql-text-muted);
}
.install__clash {
	font-size: 11px;
	color: var(--ql-warning);
}
.install__roles {
	display: flex;
	flex-direction: column;
	gap: 4px;
	margin-top: 8px;
	color: var(--ql-text-secondary);
}
.install__input {
	padding: 6px 10px;
	font-size: 14px;
	color: var(--ql-text);
	background: var(--ql-bg);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-sm);
}
.install__actions {
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}
</style>
