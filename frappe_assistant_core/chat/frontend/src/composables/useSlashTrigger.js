import { computed } from "vue";

/**
 * Slash-command detection for the composer draft. The draft must start with "/"
 * and the query after it holds no whitespace; a slash later in the text (say
 * "tell me about /api") never opens the menu.
 */
export function useSlashTrigger(message) {
	const slashMatch = computed(() => {
		const text = message.value;
		if (!text || text[0] !== "/") return null;
		// Query is everything from position 1 up to the first whitespace, if any.
		const afterSlash = text.slice(1);
		const wsIdx = afterSlash.search(/\s/);
		if (wsIdx !== -1) return null;
		return afterSlash;
	});

	const slashOpen = computed(() => slashMatch.value !== null);
	const slashQuery = computed(() => slashMatch.value || "");

	return { slashOpen, slashQuery };
}
