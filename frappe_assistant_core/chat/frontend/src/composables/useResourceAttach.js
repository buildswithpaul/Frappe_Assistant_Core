import { onBeforeUnmount, ref, toValue, watch } from "vue";
import api from "@/api/client";

export const SEARCH_DEBOUNCE_MS = 300;

// Paged, searchable listing of one MCP server's resources. Shared by the
// connection detail's Resources tab and the composer's attach picker.
//
// AR filters `query` over the fetched page only, so a search restarts from the
// first page; `nextCursor` is the server's own token for the page after it.
export function useResourceList(serverName) {
	const items = ref([]);
	const loading = ref(false);
	const error = ref("");
	const supported = ref(true);
	const query = ref("");
	const nextCursor = ref(null);

	let debounceTimer = null;
	// Each request takes a ticket; only the newest ticket may write state, so a
	// slow earlier response can never overwrite a newer search.
	let latestTicket = 0;

	async function fetchPage({ cursor, append }) {
		const ticket = ++latestTicket;
		loading.value = true;
		error.value = "";
		try {
			const result = await api.connections.listResources(toValue(serverName), {
				cursor,
				query: query.value || null,
			});
			if (ticket !== latestTicket) return;
			if (result?.supported === false) {
				supported.value = false;
				return;
			}
			const page = result?.resources || [];
			items.value = append ? [...items.value, ...page] : page;
			nextCursor.value = result?.next_cursor || null;
		} catch (err) {
			if (ticket !== latestTicket) return;
			error.value = err?.message || "Couldn't load resources.";
			// A failed first page must not leave the previous query's rows on screen.
			if (!append) items.value = [];
		} finally {
			if (ticket === latestTicket) loading.value = false;
		}
	}

	// First page for the current query; replaces whatever is listed.
	function load() {
		clearTimeout(debounceTimer);
		return fetchPage({ cursor: null, append: false });
	}

	function loadMore() {
		if (!nextCursor.value || loading.value) return Promise.resolve();
		return fetchPage({ cursor: nextCursor.value, append: true });
	}

	function search(text) {
		query.value = text;
		// The old cursor belongs to the old query: Load more must not send it
		// while the debounce is pending.
		nextCursor.value = null;
		clearTimeout(debounceTimer);
		debounceTimer = setTimeout(load, SEARCH_DEBOUNCE_MS);
	}

	// Another server: nothing listed, searched or paged so far applies to it.
	watch(
		() => toValue(serverName),
		() => {
			clearTimeout(debounceTimer);
			latestTicket++;
			items.value = [];
			nextCursor.value = null;
			error.value = "";
			query.value = "";
			supported.value = true;
			load();
		}
	);

	onBeforeUnmount(() => {
		clearTimeout(debounceTimer);
		latestTicket++;
	});

	return { items, loading, error, supported, query, nextCursor, load, loadMore, search };
}
