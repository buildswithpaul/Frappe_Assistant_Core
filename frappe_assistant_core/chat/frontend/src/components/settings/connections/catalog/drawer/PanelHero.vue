<template>
	<div class="panel-hero" data-test="drawer-header">
		<ConnectorLogo :icon="icon" :fallback-icon="fallbackIcon" :title="title" :size="56" />
		<div class="panel-hero__names">
			<h2 :id="headingId" class="panel-hero__title" data-test="drawer-title" tabindex="-1">{{ title }}</h2>
			<p v-if="via || publisher || badge" class="panel-hero__meta">
				<span v-if="via" class="panel-hero__via" data-test="drawer-via">
					<ConnectorLogo v-if="viaIcon" :icon="viaIcon" :title="via" :size="16" />
					{{ __("Signs in with {0}", [via]) }}
				</span>
				<span v-else-if="publisher" data-test="drawer-publisher">{{ publisher }}</span>
				<Badge v-if="badge" theme="gray" data-test="release-badge">{{ badge }}</Badge>
			</p>
		</div>
	</div>
</template>

<script setup>
import { Badge } from "frappe-ui";
import { __ } from "@/utils/i18n";
import ConnectorLogo from "../ConnectorLogo.vue";

// Who the panel is about: the chosen app, signing in with its connector, or the connector itself
// (a group header's Add an app, a resumed sign-in), with its publisher.
defineProps({
	headingId: { type: String, required: true },
	title: { type: String, required: true },
	icon: { type: String, default: null },
	fallbackIcon: { type: String, default: null },
	// The connector an app signs in with; "" when the panel is the connector's own.
	via: { type: String, default: "" },
	viaIcon: { type: String, default: null },
	publisher: { type: String, default: "" },
	badge: { type: String, default: "" },
});
</script>

<style scoped>
.panel-hero {
	display: flex;
	align-items: center;
	gap: 14px;
	min-width: 0;
	margin-top: var(--ql-space-4);
}

.panel-hero__names {
	display: flex;
	flex-direction: column;
	gap: 4px;
	min-width: 0;
}

.panel-hero__title {
	margin: 0;
	overflow: hidden;
	font-family: var(--ql-font-display);
	font-size: 22px;
	font-weight: 600;
	line-height: 1.2;
	text-overflow: ellipsis;
	white-space: nowrap;
	color: var(--ql-text);
}

/* The drawer focuses the title when a step returns to Choose: a ring for a keyboard user only. */
.panel-hero__title:focus {
	outline: none;
}

.panel-hero__title:focus-visible {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}

.panel-hero__meta {
	display: flex;
	align-items: center;
	flex-wrap: wrap;
	gap: var(--ql-space-2);
	margin: 0;
	font-size: 13px;
	color: var(--ql-text-secondary);
}

.panel-hero__via {
	display: inline-flex;
	align-items: center;
	gap: 6px;
	--logo-radius: 4px;
}
</style>
