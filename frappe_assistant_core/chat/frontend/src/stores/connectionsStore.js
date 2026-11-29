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

	let inflight = null;

	// Getters
	const byName = (name) => connections.value.find((c) => c.server_name === name);

	const usable = computed(() => connections.value.filter((c) => c.enabled && c.status === "Active"));

	const external = computed(() => usable.value.filter((c) => !c.managed));

	// resource_count null means "not measured": keep the row, the picker finds out.
	const withResources = computed(() => usable.value.filter((c) => c.resource_count !== 0));

	const hasExternal = computed(() => external.value.length > 0);

	// Actions
	async function load({ force = false } = {}) {
		if (inflight) return inflight;
		if (loaded.value && !force) return;

		inflight = (async () => {
			try {
				const data = await api.connections.list();
				connections.value = data?.connections ?? [];
				arUnreachable.value = Boolean(data?.ar_unreachable);
				loadError.value = null;
				loaded.value = true;
			} catch (err) {
				logger.error("Failed to load connections", err);
				loadError.value = err?.message || "Could not load connections";
			} finally {
				inflight = null;
			}
		})();
		return inflight;
	}

	function invalidate() {
		loaded.value = false;
	}

	return {
		connections,
		loaded,
		loadError,
		arUnreachable,
		byName,
		usable,
		external,
		withResources,
		hasExternal,
		load,
		invalidate,
	};
});
