<template>
	<FullPageShell :title="route.name === 'connections' ? '' : __('Connections')">
		<router-view />
	</FullPageShell>
</template>

<script setup>
import "@/styles/fui.js";
import { useRoute } from "vue-router";
import FullPageShell from "@/components/layout/FullPageShell.vue";
import { __ } from "@/utils/i18n";

// The list carries its own serif title (ConnectionsHeader); a connection's page keeps the bar's.
const route = useRoute();
</script>
