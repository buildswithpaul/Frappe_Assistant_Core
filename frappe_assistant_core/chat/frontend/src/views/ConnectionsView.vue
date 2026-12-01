<template>
	<FullPageShell :title="__('Connections')">
		<router-view />
	</FullPageShell>
</template>

<script setup>
import FullPageShell from "@/components/layout/FullPageShell.vue";
import { __ } from "@/utils/i18n";
</script>
