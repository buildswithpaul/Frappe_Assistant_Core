import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useConnectionsStore } from "@/stores/connectionsStore";

export const VIEWS = ["connected", "browse"];

const asView = (value) => (VIEWS.includes(value) ? value : "");

/**
 * Which half of Settings → Connections is showing: the user's connections or
 * the directory of apps. A choice lives in the route query (?view=) so a
 * refresh or a shared link keeps it; without one the page picks for the user.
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

	// An AR without the catalog has nothing to browse.
	const browseAvailable = computed(() => store.catalogSupported !== false);

	// Every FAC Cloud user has the managed site connection, so only a connection
	// the user added means there is something of theirs to show first. Until the
	// list has loaded, Connected holds the loading line or the error.
	const defaultView = computed(() => {
		if (!store.loaded || store.arUnreachable) return "connected";
		return store.connections.some((c) => !c.managed) ? "connected" : "browse";
	});

	const view = computed(() => {
		if (!browseAvailable.value) return "connected";
		return chosen.value || defaultView.value;
	});

	function setView(next) {
		const value = asView(next);
		if (!value) return;
		chosen.value = value;
		router.replace({ query: { ...route.query, view: value } });
	}

	return { view, setView, browseAvailable };
}
