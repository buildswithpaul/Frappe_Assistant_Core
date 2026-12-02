<template>
	<FullPageShell :title="route.name === 'connections' ? '' : __('Connections')">
		<router-view />
	</FullPageShell>
</template>

<script setup>
// frappe-ui's stylesheets and their Quiet Ledger bridge ship in this route's async chunk, so only
// Connections loads them. The bridge comes last so its variables override frappe-ui's.
import "@/styles/frappe-ui-base.css";
import "@/styles/frappe-ui.css";
import "@/styles/frappe-ui-bridge.css";
import { useRoute } from "vue-router";
import FullPageShell from "@/components/layout/FullPageShell.vue";
import { __ } from "@/utils/i18n";

// The list carries its own serif title (ConnectionsHeader); a connection's page keeps the bar's.
const route = useRoute();
</script>
