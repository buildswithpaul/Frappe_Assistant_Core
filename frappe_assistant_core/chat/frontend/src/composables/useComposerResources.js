import { computed, inject, ref, watch } from "vue";
import { routerKey } from "vue-router";
import { useConnectionsStore } from "@/stores/connectionsStore";
import { useResourceAttach } from "@/composables/useResourceAttach";

/**
 * The composer's "attach from a connection" flow: the + menu's From {server}… items,
 * the resource picker they open, and the hint to connect a server when none is.
 * `plusOpen` is the composer's + menu state; `addFiles` its attachment pipeline.
 */
export function useComposerResources({ addFiles, plusOpen }) {
	const connectionsStore = useConnectionsStore();
	// The Desk widget mounts the composer under a router shim; a bare test mount has none.
	const router = inject(routerKey, null);
	const { attach } = useResourceAttach({ addFiles });
	const pickerServer = ref(null);

	watch(plusOpen, (open) => {
		if (open) connectionsStore.load();
	});

	const resourceServers = computed(() => connectionsStore.withResources.map((c) => c.server_name));
	const showConnectHint = computed(() => connectionsStore.loaded && !connectionsStore.hasExternal);

	function openPicker(server) {
		pickerServer.value = server;
		plusOpen.value = false;
	}

	function pickResource({ server, uri, name }) {
		pickerServer.value = null;
		return attach(server, uri, name);
	}

	function openConnections() {
		plusOpen.value = false;
		router?.push({ name: "SettingsConnections" });
	}

	return { resourceServers, showConnectHint, pickerServer, openPicker, pickResource, openConnections };
}
