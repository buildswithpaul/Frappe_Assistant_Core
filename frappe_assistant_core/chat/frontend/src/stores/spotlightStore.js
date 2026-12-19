import { defineStore } from "pinia";
import { ref } from "vue";
import { api } from "@/api/client";
import { logger } from "@/utils/logger";
import { safeActionUrl } from "@/components/notifications/typeMeta";
import { useNotificationStore } from "@/stores/notificationStore";
import { useUserStore } from "@/stores/userStore";
import { useTourStore } from "@/stores/tourStore";
import { getSurface } from "@/stores/chat/surface";
import { personalLimitBlock } from "@/utils/personalLimit";
import { useFlowStatus } from "@/composables/useFlowStatus";
import {
	DAILY_KEY,
	QUOTA_KEY,
	announcementContent,
	cycleStart,
	localDate,
	pickAnnouncement,
	quotaContent,
	quotaThreshold,
	storage,
} from "@/components/spotlight/spotlightRules";

// The Desk widget keeps its own daily cap under its own surface, so one surface
// showing a Spotlight never consumes the other's.
const surfaceKey = () => getSurface().spotlightSurface;

export const useSpotlightStore = defineStore("spotlight", () => {
	const current = ref(null);
	let shownThisLoad = false;
	let blockedShownThisLoad = false;
	let quotaStatus = null;
	let quotaState = "idle"; // idle | pending | done

	async function fetchQuota() {
		try {
			const status = await api.billing.getQuotaStatus();
			return status && status.success !== false ? status : null;
		} catch (err) {
			logger.error("Spotlight quota fetch failed:", err);
			return null;
		}
	}

	// Flow is named among what is paused when its models spend the same credits. Asked only once
	// they are spent: the card names nothing otherwise.
	async function quotaCard(status) {
		const spent = quotaThreshold(status) === 100;
		const flowOnFacCloud = spent && (await useFlowStatus().loadFlowStatus())?.using_fac_cloud === true;
		return quotaContent(status, personalLimitBlock(useUserStore().myCreditStatus), { flowOnFacCloud });
	}

	async function evaluate() {
		const user = useUserStore();
		if (shownThisLoad || current.value || useTourStore().isOpen || user.registrationStatus !== "ready") return;
		// Never over the first-login tour; SpotlightHost re-evaluates when it closes.
		if (useTourStore().coachOpen) return;
		const who = user.user;

		if (user.isAdmin && quotaState === "pending") return; // the in-flight check decides first
		if (user.isAdmin && quotaState === "idle") {
			quotaState = "pending";
			const status = await fetchQuota();
			const threshold = quotaThreshold(status);
			const card = threshold && !storage.get(QUOTA_KEY(who, cycleStart(status), threshold))
				? await quotaCard(status)
				: null;
			quotaState = "done";
			if (shownThisLoad || current.value) return;
			quotaStatus = status;
			if (card) {
				current.value = card;
				shownThisLoad = true;
				return;
			}
		}

		const announcement = pickAnnouncement(useNotificationStore().activeNotifications);
		if (announcement && storage.get(DAILY_KEY(who, surfaceKey())) !== localDate()) {
			current.value = announcementContent(announcement);
			storage.set(DAILY_KEY(who, surfaceKey()), localDate());
			shownThisLoad = true;
		}
	}

	async function onQuotaExhausted() {
		if (!useUserStore().isAdmin || blockedShownThisLoad) return;
		blockedShownThisLoad = true;
		quotaStatus = {
			...((await fetchQuota()) || {}),
			credits_exhausted: true,
			is_fallback: false,
			is_unlimited: false,
		};
		current.value = await quotaCard(quotaStatus);
		shownThisLoad = true;
	}

	/** Close for this page load only: no dismissal is recorded, so it returns tomorrow. */
	function close() {
		current.value = null;
	}

	function dismiss() {
		const content = current.value;
		if (!content) return;
		if (content.kind === "quota") {
			storage.set(QUOTA_KEY(useUserStore().user, cycleStart(quotaStatus), content.threshold), "1");
		} else {
			useNotificationStore().dismiss(content.id);
		}
		current.value = null;
	}

	function go(target, router) {
		if (!target) return;
		if (target.route) {
			router.push(target.route);
		} else if (target.url) {
			const safe = safeActionUrl(target.url);
			if (safe) window.open(safe, "_blank", "noopener");
		}
	}

	function primary(router) {
		const target = current.value?.primary;
		dismiss();
		go(target, router);
	}

	function secondary(router) {
		const target = current.value?.secondary;
		dismiss();
		go(target, router);
	}

	return { current, evaluate, onQuotaExhausted, close, dismiss, primary, secondary };
});
