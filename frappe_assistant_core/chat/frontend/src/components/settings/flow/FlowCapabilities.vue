<template>
	<FlowCard :title="__('What Flow can use')">
		<dl class="flow-can">
			<div class="flow-can__row" data-test="flow-can-fac">
				<dt>{{ __("FAC agent") }}</dt>
				<dd>
					{{ __("Data imports, dashboards, email and more. Flow's Assistant hands it the work.") }}
					<span v-if="!on">{{ __("With FAC Cloud it also makes PDF documents.") }}</span>
				</dd>
			</div>
			<div class="flow-can__row" data-test="flow-can-apps">
				<dt>{{ __("Connected apps") }}</dt>
				<dd>
					<template v-if="on">
						<span data-test="flow-apps">{{ appsLine }}</span>
						<router-link class="flow-can__link" data-test="flow-manage-apps" :to="{ name: 'connections' }">
							{{ __("Manage") }}
						</router-link>
						<span class="flow-can__hint">{{ __("Each person uses their own, and needs a FAC Chat seat.") }}</span>
					</template>
					<template v-else>{{ __("The apps you connect here, once FAC Cloud is on in Flow.") }}</template>
				</dd>
			</div>
		</dl>
	</FlowCard>
</template>

<script setup>
import { computed, onMounted } from "vue";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { __ } from "@/utils/i18n";
import FlowCard from "./FlowCard.vue";

// Names shown before "and N more".
const SHOWN = 4;

defineProps({
	// Whether Flow uses FAC Cloud: connected apps reach Flow only then.
	on: { type: Boolean, default: false },
});

const store = useConnectionsStore();
onMounted(() => store.load());

const appsLine = computed(() => {
	if (!store.loaded) return store.loadError ? __("Couldn't load your connections.") : __("Loading...");
	const names = store.usable.map((connection) => connection.server_name);
	if (!names.length) return __("You haven't connected any yet.");
	const more = names.length - SHOWN;
	const listed = names.slice(0, SHOWN).join(", ");
	return more > 0 ? __("{0} and {1} more", [listed, more]) : listed;
});
</script>

<style scoped>
.flow-can {
	display: flex;
	flex-direction: column;
	gap: var(--ql-space-4);
	margin: 0;
	font-size: 0.8125rem;
	line-height: 1.5;
}

.flow-can__row {
	display: grid;
	grid-template-columns: minmax(0, 10rem) minmax(0, 1fr);
	gap: var(--ql-space-1) var(--ql-space-4);
}

.flow-can dt {
	font-weight: 600;
	color: var(--ql-text);
}

.flow-can dd {
	margin: 0;
	max-width: 70ch;
	color: var(--ql-text-secondary);
}

.flow-can__link {
	margin-left: var(--ql-space-2);
	color: var(--ql-accent);
}

.flow-can__hint {
	display: block;
}

@media (max-width: 640px) {
	.flow-can__row {
		grid-template-columns: minmax(0, 1fr);
	}
}
</style>
