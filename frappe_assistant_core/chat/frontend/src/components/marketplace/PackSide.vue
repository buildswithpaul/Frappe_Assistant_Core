<template>
	<aside class="pack-side" data-test="pack-side">
		<section v-if="!pack.installed" class="pack-side__card">
			<h2 class="pack-side__title">{{ __("Install") }}</h2>
			<p v-if="addsLine" class="pack-side__text">{{ __("Adds {0}.", [addsLine]) }}</p>
			<ul v-if="refusals.length" class="pack-side__refusals" data-test="install-missing">
				<li v-for="line in refusals" :key="line">{{ line }}</li>
			</ul>
			<Button
				variant="solid"
				class="pack-side__wide"
				:disabled="!preview || refusals.length > 0"
				data-test="install"
				@click="emit('install')"
			>
				{{ __("Install") }}
			</Button>
		</section>

		<section v-else class="pack-side__card">
			<h2 class="pack-side__title">{{ __("On this site") }}</h2>
			<p class="pack-side__text">
				{{ pack.installed_version ? __("Version {0} is installed.", [pack.installed_version]) : __("Installed.") }}
				<template v-if="pack.installed_status === 'Update available'">
					{{ __("Version {0} is available.", [pack.version]) }}
				</template>
			</p>
			<div class="pack-side__buttons">
				<Button
					v-if="pack.installed_status === 'Update available'"
					variant="solid"
					data-test="update"
					@click="emit('update')"
				>
					{{ __("Update") }}
				</Button>
				<Button v-if="pack.can_roll_back" variant="outline" data-test="rollback" @click="emit('rollback')">
					{{ __("Roll back") }}
				</Button>
				<Button
					variant="outline"
					theme="red"
					:disabled="!uninstallReady"
					data-test="uninstall"
					@click="emit('uninstall')"
				>
					{{ __("Uninstall") }}
				</Button>
			</div>
		</section>

		<section class="pack-side__card">
			<h2 class="pack-side__title">{{ __("Details") }}</h2>
			<dl class="pack-side__facts">
				<template v-if="pack.category">
					<dt>{{ __("Category") }}</dt>
					<dd>{{ pack.category }}</dd>
				</template>
				<dt>{{ __("Version") }}</dt>
				<dd>{{ pack.version || "—" }}</dd>
				<template v-if="pack.author">
					<dt>{{ __("Author") }}</dt>
					<dd>{{ pack.author }}</dd>
				</template>
				<template v-if="repoUrl">
					<dt>{{ __("Repo") }}</dt>
					<dd>
						<a :href="repoUrl" target="_blank" rel="noopener noreferrer">{{ repoTitle || repoUrl }}</a>
					</dd>
				</template>
				<template v-if="commit">
					<dt>{{ __("Commit") }}</dt>
					<dd class="pack-side__mono">{{ commit.slice(0, 12) }}</dd>
				</template>
				<dt>{{ __("Needs") }}</dt>
				<dd data-test="pack-requires">{{ needsLine }}</dd>
			</dl>
		</section>
	</aside>
</template>

<script setup>
import { computed } from "vue";
import { Button } from "frappe-ui";
import { __ } from "@/utils/i18n";
import { countsLine } from "./packFormat";

const props = defineProps({
	// The pack's catalogue row from list_packs.
	pack: { type: Object, required: true },
	// preview_install's answer while the pack is not installed.
	preview: { type: Object, default: null },
	repoUrl: { type: String, default: "" },
	repoTitle: { type: String, default: "" },
	// The commit the contents on this page come from.
	commit: { type: String, default: "" },
	// Uninstall stays off until the page can name what it deletes.
	uninstallReady: { type: Boolean, default: false },
});
const emit = defineEmits(["install", "update", "rollback", "uninstall"]);

const addsLine = computed(() => countsLine(props.pack.item_counts));

// The installer refuses a pack for any of these, so Install says why instead of failing.
const refusals = computed(() => {
	const p = props.preview;
	if (!p) return [];
	return [
		p.blocked ? p.block_reason || __("Blocked by the marketplace.") : null,
		p.invalid_reason,
		...(p.read_scope_problems || []),
		...(p.missing || []),
	].filter(Boolean);
});

const needsLine = computed(() => {
	const requires = props.pack.requires || {};
	const names = [...(requires.apps || []), ...(requires.doctypes || []), ...(requires.reports || [])];
	return names.length ? names.join(", ") : __("Nothing extra");
});
</script>

<style scoped>
.pack-side {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	min-width: 0;
}

.pack-side__card {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-3);
	padding: var(--ql-space-4);
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 14px;
}

.pack-side__title {
	margin: 0;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text);
}

.pack-side__text {
	margin: 0;
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.pack-side__refusals {
	margin: 0;
	padding: var(--ql-space-2) var(--ql-space-3) var(--ql-space-2) calc(var(--ql-space-3) + 14px);
	font-size: 13px;
	line-height: 1.45;
	color: var(--ql-danger);
	background: color-mix(in srgb, var(--ql-danger) 7%, var(--ql-surface));
	border-radius: 10px;
}

.pack-side__wide {
	width: 100%;
}

.pack-side__buttons {
	display: flex;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
}

.pack-side__facts {
	display: grid;
	grid-template-columns: max-content minmax(0, 1fr);
	gap: var(--ql-space-2) var(--ql-space-4);
	margin: 0;
	font-size: 13px;
}

.pack-side__facts dt {
	color: var(--ql-text-muted);
}

.pack-side__facts dd {
	margin: 0;
	color: var(--ql-text);
	overflow-wrap: anywhere;
}

.pack-side__facts a {
	color: var(--ql-accent);
	text-decoration: none;
}

.pack-side__facts a:hover {
	text-decoration: underline;
	text-underline-offset: 2px;
}

.pack-side__mono {
	font-family: var(--ql-font-mono, ui-monospace, monospace);
	font-size: 12px;
}
</style>
