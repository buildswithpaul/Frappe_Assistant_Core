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
	// Resources being read for attaching, as { server, uri }.
	const attaching = ref([]);
	const isAttaching = (server, uri) => attaching.value.some((a) => a.server === server && a.uri === uri);
	const attachingUris = computed(() =>
		attaching.value.filter((a) => a.server === pickerServer.value).map((a) => a.uri)
	);

	watch(plusOpen, (open) => {
		if (open) connectionsStore.load();
	});

	const resourceServers = computed(() => connectionsStore.withResources.map((c) => c.server_name));
	const showConnectHint = computed(() => connectionsStore.loaded && !connectionsStore.hasExternal);

	function openPicker(server) {
		pickerServer.value = server;
		plusOpen.value = false;
	}

	// The picker stays open while the resource is read, showing it as attaching; a second
	// pick of the same one is ignored. It closes once the file is in the composer, and stays
	// open after a failure (the toast says why) so another can be picked.
	async function pickResource({ server, uri, name }) {
		if (isAttaching(server, uri)) return false;
		attaching.value = [...attaching.value, { server, uri }];
		const attached = await attach(server, uri, name);
		attaching.value = attaching.value.filter((a) => a.server !== server || a.uri !== uri);
		if (attached && pickerServer.value === server) pickerServer.value = null;
		return attached;
	}

	// With a server, its detail view, where Reconnect lives.
	function openConnections(server = null) {
		plusOpen.value = false;
		pickerServer.value = null;
		if (server) {
			router?.push({ name: "SettingsConnection", params: { server } });
		} else {
			router?.push({ name: "SettingsConnections" });
		}
	}

	return {
		resourceServers,
		showConnectHint,
		pickerServer,
		attachingUris,
		openPicker,
		pickResource,
		openConnections,
	};
}
