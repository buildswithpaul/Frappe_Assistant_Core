import { computed, ref } from "vue";
import { api } from "@/api/client";

// Shared by the Connections list (does this site get a Flow row?) and the Flow page, so one
// answer serves both and a change on the page updates the row. Null until the first answer.
const status = ref(null);
let inflight = null;

export function resetFlowStatus() {
	status.value = null;
	inflight = null;
}

// Flow's share of the credits (AR's usage.flow), the site's plan credits (usage.usage) and the
// bought credits outside the plan, as far as the billing dashboard can say. All are FAC Cloud's
// own figures: the site's cached `subscription` can lag them.
export async function loadFlowCredits() {
	try {
		const dashboard = await api.billing.getDashboard();
		const usage = dashboard?.usage;
		return {
			flow: usage?.flow ?? null,
			plan: usage?.usage ?? null,
			bought: Number(usage?.credit_balance) || 0,
		};
	} catch {
		return { flow: null, plan: null, bought: 0 };
	}
}

export function useFlowStatus() {
	// Admin only: the endpoint is System Manager only. A failed ask leaves the status as it was,
	// so a site we cannot ask about shows no Flow entry rather than a broken one.
	function loadFlowStatus({ force = false } = {}) {
		if (inflight) return inflight;
		if (status.value && !force) return Promise.resolve(status.value);
		inflight = api.flow
			.getStatus()
			.then((result) => {
				status.value = result || { flow: false };
				return status.value;
			})
			.catch(() => status.value)
			.finally(() => {
				inflight = null;
			});
		return inflight;
	}

	return {
		status,
		hasFlow: computed(() => status.value?.flow === true),
		loadFlowStatus,
	};
}
