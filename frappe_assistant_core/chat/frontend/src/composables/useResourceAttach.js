import { onBeforeUnmount, ref, toValue, watch } from "vue";
import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { __ } from "@/utils/i18n";

export const SEARCH_DEBOUNCE_MS = 300;

// A resource without a name shows the last segment of its URI.
export function resourceDisplayName(resource) {
	if (resource.name) return resource.name;
	const segments = resource.uri.split(/[/:]/).filter(Boolean);
	return segments[segments.length - 1] || resource.uri;
}

function base64ToBytes(base64) {
	let binary;
	try {
		binary = atob(base64);
	} catch {
		// InvalidCharacterError: the server sent data that is not base64.
		throw new Error(__("Couldn't attach that resource."));
	}
	const bytes = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
	return bytes;
}

/**
 * The File a read resource attaches as. The server already sized, typed and named it,
 * and prepended the source header to text; a resource it refused throws its reason.
 */
export function resourceToFile(result) {
	if (result?.supported === false) throw new Error(__("This connection cannot share its resources."));
	if (result?.refused) throw new Error(result.refused);
	const options = { type: result.mime_type || "" };
	if (result.blob != null) return new File([base64ToBytes(result.blob)], result.file_name, options);
	return new File([result.text ?? ""], result.file_name, options);
}

/**
 * Attach a connected server's resource to the message being written. The File goes
 * through the composer's `addFiles`, so it uploads like any picked file.
 */
export function useResourceAttach({ addFiles }) {
	const { showError } = useToast();

	async function attach(serverName, uri, name = null) {
		try {
			const result = await api.connections.readResource(serverName, uri, name);
			addFiles([resourceToFile(result)]);
			return true;
		} catch (err) {
			showError(err?.userMessage || err?.message || __("Couldn't attach that resource."));
			return false;
		}
	}

	return { attach };
}

// Paged, searchable listing of one MCP server's resources. Shared by the
// connection detail's Resources tab and the composer's attach picker.
//
// AR filters `query` over the fetched page only, so a search restarts from the
// first page; `nextCursor` is the server's own token for the page after it.
//
// AR reports an OAuth or server failure in a 200 body; it lands in `error` like a
// failed request, with `reconnect` set when signing in again is the fix.

// A page that repeats a row already listed must not list it twice (rows key on uri).
function appendNew(items, page) {
	const seen = new Set(items.map((r) => r.uri));
	return [...items, ...page.filter((r) => !seen.has(r.uri))];
}

export function useResourceList(serverName) {
	const items = ref([]);
	const loading = ref(false);
	const error = ref("");
	const reconnect = ref(false);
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
		reconnect.value = false;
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
			items.value = append ? appendNew(items.value, page) : page;
			nextCursor.value = result?.next_cursor || null;
			error.value = result?.error || "";
			reconnect.value = Boolean(result?.error && result?.action_required);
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
			reconnect.value = false;
			query.value = "";
			supported.value = true;
			load();
		}
	);

	onBeforeUnmount(() => {
		clearTimeout(debounceTimer);
		latestTicket++;
	});

	return { items, loading, error, reconnect, supported, query, nextCursor, load, loadMore, search };
}
