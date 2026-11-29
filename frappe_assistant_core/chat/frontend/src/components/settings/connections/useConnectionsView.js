import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useConnectionsStore } from "@/stores/connectionsStore";

export const VIEWS = ["connected", "browse"];

const asView = (value) => (VIEWS.includes(value) ? value : "");

/**
 * Which half of Settings → Connections is showing: the user's connections or
 * the directory of apps. A choice lives in the route query (?view=) so a
 * refresh or a shared link keeps it; without one the page picks once, when it
 * first knows enough, and then leaves the view to the user.
 */
export function useConnectionsView() {
	const store = useConnectionsStore();
	const route = useRoute();
	const router = useRouter();

	const chosen = ref(asView(route.query?.view));
	watch(
		() => route.query?.view,
		(value) => {
			chosen.value = asView(value);
		}
	);

	// Only a catalog AR has confirmed: until it answers, and on an AR without
	// it, there is nothing to browse and no switch to show.
	const browseAvailable = computed(() => store.catalogSupported === true);

	// Every FAC Cloud user has the managed site connection, so only a connection
	// the user added means there is something of theirs to show first. A failed
	// or unreachable list opens Connected, where the error is shown.
	const ready = computed(
		() => store.catalogSupported !== null && (store.loaded || Boolean(store.loadError))
	);
	const defaultView = ref("");
	watch(
		ready,
		(isReady) => {
			if (!isReady || defaultView.value) return;
			const listUsable = store.loaded && !store.arUnreachable;
			const hasOwn = store.connections.some((c) => !c.managed);
			defaultView.value = listUsable && !hasOwn ? "browse" : "connected";
		},
		{ immediate: true }
	);

	const view = computed(() => {
		if (!browseAvailable.value) return "connected";
		return chosen.value || defaultView.value || "connected";
	});

	function setView(next) {
		const value = asView(next);
		if (!value) return;
		chosen.value = value;
		router.replace({ query: { ...route.query, view: value } });
	}

	return { view, setView, browseAvailable };
}
