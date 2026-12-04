<template>
	<button
		v-if="canInstall && !needsInstructions"
		type="button"
		class="page-app-install"
		data-test="page-app-install"
		@click="promptInstall"
	>
		{{ __("Install") }}
	</button>
	<!-- iPhone and iPad have no install prompt: the page is added from Safari's Share menu. -->
	<p v-else-if="canInstall" class="page-app-install-steps" role="note">
		{{ __("To install, tap Share, then Add to Home Screen.") }}
	</p>
</template>

<script setup>
import { usePwaInstall } from "@/composables/usePwaInstall";
import { __ } from "@/utils/i18n";

const { canInstall, needsInstructions, promptInstall } = usePwaInstall();
</script>

<style scoped>
.page-app-install {
	padding: 6px 12px;
	border: 1px solid var(--ql-border);
	border-radius: 8px;
	background: var(--ql-surface);
	color: var(--ql-text);
	font: inherit;
	font-size: 13px;
	font-weight: 600;
	cursor: pointer;
}
.page-app-install-steps {
	margin: 0;
	font-size: 12px;
	color: var(--ql-text-secondary);
}
</style>
