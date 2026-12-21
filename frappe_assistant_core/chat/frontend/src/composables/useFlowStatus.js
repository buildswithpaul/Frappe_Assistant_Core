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

// Flow's share of the credits (AR's usage.flow), or null when the billing dashboard cannot say.
export async function loadFlowUsage() {
	try {
		return (await api.billing.getDashboard())?.usage?.flow ?? null;
	} catch {
		return null;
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
