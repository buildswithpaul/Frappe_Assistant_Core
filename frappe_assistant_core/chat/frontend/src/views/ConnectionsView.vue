<template>
	<FullPageShell :title="__('Connections')">
		<router-view />
	</FullPageShell>
</template>

<script setup>
// frappe-ui's stylesheet and its Quiet Ledger bridge ship in this route's async chunk, so only
// Connections loads them.
import "@/styles/frappe-ui.css";
import "@/styles/frappe-ui-bridge.css";
import FullPageShell from "@/components/layout/FullPageShell.vue";
import { __ } from "@/utils/i18n";
</script>
