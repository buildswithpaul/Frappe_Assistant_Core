import { nextTick } from "vue";

// Two clicks in one tick land before the parent re-renders `submitting`; only the first decides.
// The claim is released on the next tick, even if that tick rejects, so a decision whose send failed
// can be made again.
export function useDecisionClaim() {
	let claimed = false;
	return function claimDecision() {
		if (claimed) return false;
		claimed = true;
		nextTick().finally(() => (claimed = false));
		return true;
	};
}
