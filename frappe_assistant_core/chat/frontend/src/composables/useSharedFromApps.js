import { onBeforeUnmount, watch } from "vue";
import { MAX_PROMPT_CHARS } from "@/composables/usePromptFromRoute";
import { takeShare } from "@/utils/sharedFromApps";

/**
 * `/chat?shared=1` is where the service worker opens a share from another app (Android's
 * share sheet). The shared text becomes the new chat's draft and the files are attached,
 * as if picked with the attach button. Never sends: the user adds what they want done.
 * The query is stripped so a reload cannot paste the share again.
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
	let cancelFiles = () => {};

	async function apply(shared) {
		if (shared === undefined) return;
		router.replace({ path: route.path, query: { ...route.query, shared: undefined }, hash: route.hash });
		if (!caches || !isNewChat()) return;

		const share = await takeShare(caches);
		if (!share) return;
		if (share.text) pendingPrompt.value = share.text.slice(0, MAX_PROMPT_CHARS);
		if (share.files.length) cancelFiles = handToComposer(share.files);
	}

	watch(() => route.query.shared, apply, { immediate: true });
	// Files still waiting for a composer must not land in another conversation's.
	onBeforeUnmount(() => cancelFiles());
}
