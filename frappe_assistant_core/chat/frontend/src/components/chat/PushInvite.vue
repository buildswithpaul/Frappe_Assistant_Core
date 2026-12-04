<template>
	<div v-if="visible" class="push-invite" data-test="push-invite" role="region" :aria-label="__('Notifications')">
		<p v-if="turnedOn" class="push-invite-done" role="status" data-test="push-invite-done">
			{{ __("Notifications are on for this device.") }}
		</p>
		<p v-else-if="problem === 'blocked'" class="push-invite-note" role="alert" data-test="push-invite-blocked">
			{{ __("Notifications are blocked for this site. Allow them in your browser or phone settings, then turn them on in Settings › Notifications.") }}
		</p>
		<template v-else>
			<div class="push-invite-title">{{ __("Get notified when FACO needs you") }}</div>
			<p class="push-invite-text">
				{{ __("FACO can tell you on this device when it is waiting for your approval, even when FAC Chat is closed.") }}
			</p>
			<p v-if="problem === 'failed'" class="push-invite-note" role="alert" data-test="push-invite-failed">
				{{ __("That did not work. Please try again.") }}
			</p>
			<div class="push-invite-actions">
				<button type="button" class="push-invite-on" data-test="push-invite-on" :disabled="busy" @click="turnOn">
					{{ __("Turn on") }}
				</button>
				<button type="button" class="push-invite-later" data-test="push-invite-later" @click="notNow">
					{{ __("Not now") }}
				</button>
			</div>
		</template>
	</div>
</template>

<script setup>
import { computed, onMounted, ref } from "vue";
import { usePushNotifications } from "@/composables/usePushNotifications";
import { canInvite, dismissInvite, inviteDismissed } from "@/utils/pushInvite";
import { __ } from "@/utils/i18n";

// Offers push notifications while FACO waits on an approval (mounted by ChatInterface).
const { support, enabled, busy, problem, refresh, enable } = usePushNotifications();

const checked = ref(false);
const offered = ref(false);
const turnedOn = ref(false);

onMounted(async () => {
	await refresh();
	offered.value = canInvite({
		support: support.value,
		enabled: enabled.value,
		permission: globalThis.Notification?.permission,
		controlled: Boolean(globalThis.navigator?.serviceWorker?.controller),
		dismissed: inviteDismissed(),
	});
	checked.value = true;
});

const visible = computed(() => checked.value && offered.value);

async function turnOn() {
	await enable();
	if (enabled.value) turnedOn.value = true;
	// The browser will not ask again once refused, so neither does FAC Chat.
	else if (problem.value === "blocked") dismissInvite();
}

function notNow() {
	dismissInvite();
	offered.value = false;
}
</script>

<style scoped>
.push-invite {
	display: flex;
	flex-direction: column;
	gap: 0.5rem;
	margin: 0 0 18px;
	padding: 0.875rem 1rem;
	background: var(--ql-accent-soft);
	border: 1px solid var(--ql-border);
	border-radius: var(--ql-radius-lg);
	color: var(--ql-text);
	font-family: var(--ql-font-ui);
	font-size: 0.875rem;
}

.push-invite-title {
	font-weight: 600;
}

.push-invite-text,
.push-invite-note,
.push-invite-done {
	margin: 0;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}

.push-invite-done {
	color: var(--ql-text);
}

.push-invite-actions {
	display: flex;
	gap: 0.5rem;
}

.push-invite-actions button {
	min-height: 36px;
	padding: 0 0.875rem;
	border-radius: var(--ql-radius-md);
	font-size: 0.8125rem;
	font-weight: 600;
	cursor: pointer;
}

.push-invite-on {
	background: var(--ql-accent);
	color: #fff;
	border: 1px solid var(--ql-accent);
}

.push-invite-on:disabled {
	opacity: 0.6;
	cursor: default;
}

.push-invite-later {
	background: var(--ql-surface);
	color: var(--ql-text);
	border: 1px solid var(--ql-border);
}
</style>
