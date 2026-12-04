<template>
	<section class="goes-live-box">
		<h4 class="goes-live" data-test="goes-live">{{ __("This goes live") }}</h4>
		<div v-if="audience" class="goes-live-audience" data-test="goes-live-audience">
			<span class="goes-live-label">{{ __("Goes live to") }}</span>
			<Badge v-for="role in audience.roles" :key="role" class="role-chip" variant="outline" theme="gray">{{ role }}</Badge>
		</div>
		<div v-if="audience?.everyone" class="goes-live-missing" data-test="goes-live-everyone">
			{{ __("All and Guest include every user who can log in.") }}
		</div>
		<div v-if="remoteApp" class="goes-live-missing" data-test="goes-live-remote">
			{{ __("The code this switches on is stored on {0}; FACO can't show it here.", [remoteApp]) }}
		</div>
		<div v-if="loading" class="goes-live-note" data-test="goes-live-loading">
			{{ __("Loading the code that goes live…") }}
		</div>
		<div v-else-if="empty" class="goes-live-note" data-test="goes-live-empty">{{ __("(empty)") }}</div>
		<div v-if="missing" class="goes-live-missing" data-test="goes-live-missing">
			{{ __("Couldn't load the code that goes live. Check it in Desk before approving.") }}
		</div>
	</section>
</template>

<script setup>
// The "This goes live" box of an approval card: who the change reaches and the state of the code.
import { __ } from "@/utils/i18n";
import { Badge } from "@/ui/fui";

defineProps({
	// { roles, everyone } from goesLiveAudience, or null when the roles are not what changes.
	audience: { type: Object, default: null },
	loading: { type: Boolean, default: false },
	empty: { type: Boolean, default: false },
	missing: { type: Boolean, default: false },
	// The connected app that stores the code, when it is not this site's: the code can't be shown.
	remoteApp: { type: String, default: "" },
});
</script>

<style scoped>
.goes-live-box {
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding: 10px 12px;
	border-radius: var(--ql-radius-md, 8px);
	background: var(--ql-gold-soft);
}

.goes-live {
	margin: 0;
	font-size: 13px;
	font-weight: 600;
	color: var(--ql-text);
}

.goes-live-audience {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 6px;
	margin: 0;
}

.goes-live-label {
	color: var(--ql-text-secondary);
	margin-right: 2px;
}

.goes-live-note {
	margin: 0;
	color: var(--ql-text-secondary);
}

.goes-live-missing {
	margin: 0;
	color: var(--ql-danger);
}
</style>
