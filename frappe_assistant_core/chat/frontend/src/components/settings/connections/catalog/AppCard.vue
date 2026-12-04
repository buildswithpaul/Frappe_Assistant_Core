<template>
	<article class="app-card" :class="{ 'is-featured': featured }" data-test="app-card" :data-id="entry.id">
		<div class="app-card__top">
			<ConnectorLogo
				class="app-card__logo"
				data-test="app-logo"
				:icon="entry.icon"
				:fallback-icon="entry.fallbackIcon"
				:title="entry.name"
				:size="featured ? 56 : 40"
			/>
			<AppCardAction v-if="!actionInFoot" :entry="entry" :featured="featured" @open="open" />
		</div>

		<div class="app-card__title">
			<h3 class="app-card__name">{{ entry.name }}</h3>
			<Badge v-if="entry.isNew" theme="green" data-test="new-badge">{{ __("New") }}</Badge>
			<Badge v-if="entry.releaseBadge" theme="gray" data-test="release-badge">{{ entry.releaseBadge }}</Badge>
		</div>

		<p v-if="entry.description" class="app-card__description">{{ entry.description }}</p>

		<div v-if="entry.via || actionInFoot" class="app-card__foot">
			<span v-if="entry.via" class="app-card__via" data-test="via">
				<ConnectorLogo class="app-card__via-logo" :icon="entry.via.icon" :title="entry.via.title" :size="20" />
				<span class="app-card__via-text">{{ __("Signs in with {0}", [entry.via.title]) }}</span>
			</span>
			<AppCardAction v-if="actionInFoot" :entry="entry" featured @open="open" />
		</div>
	</article>
</template>

<script setup>
import { computed } from "vue";
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import AppCardAction from "./AppCardAction.vue";
import ConnectorLogo from "./ConnectorLogo.vue";

// One app of the directory (an AppEntry from appDirectory.js). Featured cards are larger, keep
// their whole description and spell out Add at the foot, as the approved mockup has them.
const props = defineProps({
	entry: { type: Object, required: true },
	featured: { type: Boolean, default: false },
});

const emit = defineEmits(["open"]);

const actionInFoot = computed(() => props.featured && props.entry.state === "available" && !props.entry.locked);

function open() {
	emit("open", props.entry);
}
</script>

<style scoped>
.app-card {
	--app-card-radius: 14px;
	position: relative;
	display: flex;
	flex-direction: column;
	gap: 10px;
	min-width: 0;
	min-height: 168px;
	box-sizing: border-box;
	padding: 16px;
	border: 1px solid var(--ql-border);
	border-radius: var(--app-card-radius);
	background: var(--ql-surface);
	color: var(--ql-text);
	transition:
		transform 0.2s cubic-bezier(0.32, 0.72, 0, 1),
		box-shadow 0.2s ease,
		border-color 0.2s ease;
}

.app-card:hover {
	transform: translateY(-2px);
	border-color: var(--ql-border-hover);
	box-shadow:
		0 6px 20px color-mix(in srgb, var(--ql-text) 7%, transparent),
		0 1px 3px color-mix(in srgb, var(--ql-text) 5%, transparent);
}

[data-theme="dark"] .app-card:hover {
	box-shadow: 0 8px 24px rgb(0 0 0 / 0.38);
}

/* The + turns solid while the pointer is anywhere on the card it adds. */
.app-card:not(.is-featured):hover .app-card-action.is-add {
	background: var(--ql-accent);
	color: var(--ink-base);
}

.app-card.is-featured {
	--app-card-radius: 16px;
	gap: 12px;
	padding: 20px;
	background:
		radial-gradient(120% 120% at 0% 0%, color-mix(in srgb, var(--ql-accent) 14%, transparent), transparent 55%),
		var(--ql-surface);
}

.app-card__top {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	justify-content: space-between;
	gap: 8px;
}

.app-card__logo {
	--logo-radius: 11px;
}

.is-featured .app-card__logo {
	--logo-radius: 15px;
}

.app-card__title {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	min-width: 0;
}

.app-card__name {
	margin: 2px 0 0;
	font-size: 14.5px;
	font-weight: 600;
	line-height: 1.3;
	overflow-wrap: anywhere;
}

.is-featured .app-card__name {
	margin: 0;
	font-size: 16px;
}

.app-card__description {
	display: -webkit-box;
	overflow: hidden;
	-webkit-box-orient: vertical;
	-webkit-line-clamp: 2;
	line-clamp: 2;
	margin: 0;
	font-size: 13px;
	line-height: 1.5;
	color: var(--ql-text-secondary);
}

.is-featured .app-card__description {
	display: block;
	overflow: visible;
	font-size: 14px;
}

.app-card__foot {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	margin-top: auto;
}

.is-featured .app-card__foot {
	gap: 12px;
	padding-top: 4px;
}

.app-card__via {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	min-width: 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}

.app-card__via-logo {
	--logo-radius: 5px;
}

.app-card__via-text {
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

@media (prefers-reduced-motion: reduce) {
	.app-card:hover {
		transform: none;
	}
}

@media (max-width: 640px) {
	.app-card {
		min-height: 0;
		padding: 12px;
		gap: 8px;
	}

	.app-card.is-featured {
		padding: 16px;
	}

	/* Two across leaves no room for the sign-in line; the add panel names it. */
	.app-card:not(.is-featured) .app-card__foot {
		display: none;
	}
}
</style>
