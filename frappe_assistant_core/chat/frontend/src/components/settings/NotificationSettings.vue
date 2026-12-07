<template>
	<div class="notification-settings">
		<section class="profile-section">
			<h3 class="section-title">{{ __("Notifications") }}</h3>
			<p class="section-description">
				{{
					__(
						"FACO lets you know when it needs your approval or when a reply could not finish, while FAC Chat is not on your screen. Notifications show the chat's title only, never the reply."
					)
				}}
			</p>

			<template v-if="support === 'supported'">
				<div class="setting-item">
					<div class="setting-info">
						<label class="setting-label" for="push-toggle">{{ __("Notifications on this device") }}</label>
						<p class="setting-description">{{ __("Turn it on for each phone or computer you use.") }}</p>
					</div>
					<label class="toggle">
						<input
							id="push-toggle"
							type="checkbox"
							data-test="push-toggle"
							:checked="enabled"
							:disabled="busy"
							@change="$event.target.checked ? enable() : disable()"
						/>
						<span class="toggle-slider"></span>
					</label>
				</div>
				<NotificationTopics :device-on="enabled" />
			</template>

			<p v-else-if="support === 'needs-install'" class="notice" data-test="push-needs-install">
				{{ __("On iPhone and iPad, add FAC Chat to your Home Screen first: tap Share, then Add to Home Screen. Open it from there to turn notifications on.") }}
			</p>
			<p v-else class="notice" data-test="push-unsupported">
				{{ __("This browser cannot show notifications from FAC Chat.") }}
			</p>

			<p v-if="problem === 'blocked'" class="notice notice-warn" role="alert" data-test="push-blocked">
				{{ __("Notifications are blocked for this site. Allow them in your browser or phone settings, then try again.") }}
			</p>
			<p v-else-if="problem === 'failed'" class="notice notice-warn" role="alert" data-test="push-failed">
				{{ __("That did not work. Please try again.") }}
			</p>
		</section>
	</div>
</template>

<script setup>
import { onMounted } from "vue";
import NotificationTopics from "./NotificationTopics.vue";
import { usePushNotifications } from "@/composables/usePushNotifications";
import { __ } from "@/utils/i18n";

const { support, enabled, busy, problem, refresh, enable, disable } = usePushNotifications();

onMounted(refresh);
</script>

<style scoped>
.profile-section {
	background: var(--ql-surface);
	border: 1px solid var(--ql-border);
	border-radius: 12px;
	padding: 24px;
	margin-bottom: 24px;
}
.section-title {
	font-size: 16px;
	font-weight: 600;
	color: var(--ql-text);
	margin: 0 0 4px;
}
.section-description {
	color: var(--ql-text-secondary);
	font-size: 13px;
	margin: 0 0 0.5rem 0;
	line-height: 1.4;
}
.setting-item {
	display: flex;
	justify-content: space-between;
	align-items: center;
	padding: 0.75rem 0;
	gap: 1rem;
}
.setting-info {
	flex: 1;
	min-width: 0;
}
.setting-label {
	display: block;
	font-size: 0.875rem;
	font-weight: 500;
	color: var(--ql-text);
	cursor: pointer;
}
.setting-description {
	font-size: 0.75rem;
	color: var(--ql-text-muted);
	margin-top: 0.125rem;
}
.notice {
	margin: 0.75rem 0 0;
	font-size: 0.8125rem;
	line-height: 1.45;
	color: var(--ql-text-secondary);
}
.notice-warn {
	padding: 8px 10px;
	border-radius: 8px;
	background: var(--ql-gold-soft);
	color: var(--ql-text);
}
.toggle {
	position: relative;
	display: inline-block;
	width: 44px;
	height: 24px;
	flex-shrink: 0;
}
.toggle input {
	opacity: 0;
	width: 0;
	height: 0;
}
.toggle-slider {
	position: absolute;
	cursor: pointer;
	inset: 0;
	background-color: var(--ql-border);
	border-radius: 24px;
	transition: background-color 0.2s ease;
}
.toggle-slider::before {
	position: absolute;
	content: "";
	height: 18px;
	width: 18px;
	left: 3px;
	bottom: 3px;
	background-color: var(--ql-surface);
	border-radius: 50%;
	transition: all 0.2s ease;
	box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
}
.toggle input:checked + .toggle-slider {
	background-color: var(--ql-accent);
}
.toggle input:checked + .toggle-slider::before {
	transform: translateX(20px);
}
.toggle input:disabled + .toggle-slider {
	opacity: 0.6;
	cursor: wait;
}
.toggle input:focus-visible + .toggle-slider {
	outline: 2px solid var(--ql-accent);
	outline-offset: 2px;
}
</style>
