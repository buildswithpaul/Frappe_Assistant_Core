import { onBeforeUnmount, ref, watch } from "vue";
import { MAX_PROMPT_CHARS } from "@/composables/usePromptFromRoute";
import { takeShare } from "@/utils/sharedFromApps";

/**
 * `/chat?shared=1` is where the service worker opens a share from another app (Android's
 * share sheet). The share waits in `incomingShare` until the user adds it to the message
 * or discards it: any website can POST a form to the share target, and a service worker
 * cannot tell that from the OS share sheet (fetch metadata never reaches it), so nothing
 * is drafted or uploaded without the user's tap. Adding drafts the text and attaches the
 * files as if picked with the attach button; it never sends. The query is stripped so a
 * reload cannot offer the share again.
 *
 * @param {object} opts
 * @param {CacheStorage} [opts.caches] injectable for tests
 */
export function useSharedFromApps({
	route,
	router,
	pendingPrompt,
	isNewChat,
	handToComposer,
	caches = globalThis.caches,
}) {
	const incomingShare = ref(null);
	let cancelFiles = () => {};

	async function pickUp(shared) {
		if (shared === undefined) return;
		router.replace({ path: route.path, query: { ...route.query, shared: undefined }, hash: route.hash });
		if (!caches || !isNewChat()) return;

		const share = await takeShare(caches);
		if (share && (share.text || share.files.length)) incomingShare.value = share;
	}

	function addShare() {
		const share = incomingShare.value;
		if (!share) return;
		incomingShare.value = null;
		if (share.text) pendingPrompt.value = share.text.slice(0, MAX_PROMPT_CHARS);
		if (share.files.length) cancelFiles = handToComposer(share.files);
	}

	function discardShare() {
		incomingShare.value = null;
	}

	watch(() => route.query.shared, pickUp, { immediate: true });
	// Files still waiting for a composer must not land in another conversation's.
	onBeforeUnmount(() => cancelFiles());

	return { incomingShare, addShare, discardShare };
}
