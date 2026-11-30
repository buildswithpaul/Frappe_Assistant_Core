import { defineStore } from "pinia";
import { ref, computed } from "vue";
import { api } from "@/api/client";
import { logger } from "@/utils/logger";

export const useConnectionsStore = defineStore("connections", () => {
	// State
	const connections = ref([]);
	const loaded = ref(false);
	const loadError = ref(null);
	const arUnreachable = ref(false);
	const loading = ref(false);
	// The connector catalog, shared by the catalog section and the grouped rows
	// so one page render costs one listConnectors call. Empty on an AR without it.
	const connectors = ref([]);
	// null until the first catalog answer; false on an AR (or SDK) without it, or
	// when it could not be read at all — the page then has no directory to browse.
	const catalogSupported = ref(null);
	let connectorsInflight = null;

	// Bumped by force-loads; a request from an older generation never commits its result.
	let generation = 0;
	let inflight = null;

	// Getters
	const byName = (name) => connections.value.find((c) => c.server_name === name);

	const usable = computed(() => connections.value.filter((c) => c.enabled && c.status === "Active"));

	const external = computed(() => usable.value.filter((c) => !c.managed));

	// resource_count null means "not measured": keep the row, the picker finds out.
	// Absent (undefined) means an AR older than resources: it has none to offer.
	const withResources = computed(() =>
		usable.value.filter((c) => c.resource_count !== 0 && c.resource_count !== undefined)
	);

	const hasExternal = computed(() => external.value.length > 0);

	// Actions
	async function load({ force = false } = {}) {
		if (force) {
			generation += 1;
		} else {
			if (inflight) return inflight;
			if (loaded.value) return;
		}

		const requestGeneration = generation;
		const request = (async () => {
			try {
				const data = await api.connections.list();
				if (requestGeneration !== generation) return;
				connections.value = data?.connections ?? [];
				arUnreachable.value = Boolean(data?.ar_unreachable);
				loadError.value = null;
				loaded.value = true;
			} catch (err) {
				if (requestGeneration !== generation) return;
				logger.error("Failed to load connections", err);
				loadError.value = err?.message || "Could not load connections";
			}
		})();
		inflight = request;
		loading.value = true;
		// Cleared outside the async body: a synchronous throw from list() runs the
		// body's tail before `request` exists. This handler is registered before
		// any caller's await, so callers see it already cleared.
		request.finally(() => {
			if (inflight === request) {
				inflight = null;
				loading.value = false;
			}
		});
		return request;
	}

	// Callers that need fresh state (mount, a connection added or removed) call
	// this; concurrent callers share the one request.
	function loadConnectors() {
		if (connectorsInflight) return connectorsInflight;
		const request = api.connections
			.listConnectors()
			.then((payload) => {
				catalogSupported.value = Boolean(payload?.supported);
				connectors.value = payload?.supported ? payload.connectors || [] : [];
			})
			.catch((err) => {
				// The catalog is an extra: a failure hides it and leaves the page usable.
				// A refresh that fails keeps the directory already shown.
				logger.error("Failed to load connectors", err);
				if (catalogSupported.value === null) catalogSupported.value = false;
			})
			.finally(() => {
				if (connectorsInflight === request) connectorsInflight = null;
			});
		connectorsInflight = request;
		return request;
	}

	return {
		connections,
		loaded,
		loadError,
		arUnreachable,
		loading,
		byName,
		usable,
		external,
		withResources,
		hasExternal,
		connectors,
		catalogSupported,
		load,
		loadConnectors,
	};
});
