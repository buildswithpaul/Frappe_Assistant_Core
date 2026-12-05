/**
 * One Present deck across a FAC Page Group: every section of every page, in tab order. Each page's
 * own deck (pagePresent.js makePresenter, or a one-slide message for a page that did not load)
 * presents it; at a page's ends this deck opens the next or previous page through `open`, which
 * shows that tab and resolves its deck once the page has loaded.
 */
import { __ } from "@/utils/i18n";

/**
 * @param {{count: number, start: number, open: (i: number) => Promise<object>, titleOf: (i: number) => string}} options
 * @returns {{start, show, move, stop}} a deck for mountPresentControls; `move` crosses pages.
 */
export function groupDeck({ count, start, open, titleOf }) {
	let page = start;
	let deck = null;
	let inner = null;
	let opening = null;

	function state() {
		return {
			index: inner.index,
			count: inner.count,
			titles: inner.titles,
			label: __("{0} · {1} of {2}", [titleOf(page), inner.index + 1, inner.count]),
			hasPrev: page > 0 || inner.index > 0,
			hasNext: page < count - 1 || inner.index < inner.count - 1,
		};
	}

	// Opens page `target` at section `at` ("first" or "last").
	async function goTo(target, at) {
		await deck?.stop();
		const next = await open(target);
		let shown = await next.start();
		if (at === "last" && shown.count > 1) shown = await next.show(shown.count - 1);
		// Together, so a state read while opening never pairs one page's title with another's slides.
		[page, deck, inner] = [target, next, shown];
		return state();
	}

	// One move at a time: a key pressed while a page opens gets the current place back.
	function busy(run) {
		if (opening) return Promise.resolve(state());
		opening = run().finally(() => {
			opening = null;
		});
		return opening;
	}

	async function step(action) {
		// A page's script may add sections after it opened; re-count before leaving it.
		if (action === "next" || action === "last") inner = await deck.show(inner.index);
		const last = inner.count - 1;
		if (action === "next") {
			if (inner.index < last) inner = await deck.show(inner.index + 1);
			else if (page < count - 1) return goTo(page + 1, "first");
		} else if (action === "prev") {
			if (inner.index > 0) inner = await deck.show(inner.index - 1);
			else if (page > 0) return goTo(page - 1, "last");
		} else if (action === "first") {
			if (page !== 0) return goTo(0, "first");
			inner = await deck.show(0);
		} else if (action === "last") {
			if (page !== count - 1) return goTo(count - 1, "last");
			inner = await deck.show(last);
		}
		return state();
	}

	return {
		start: () => busy(() => goTo(start, "first")),
		show: async (index) => {
			inner = await deck.show(index);
			return state();
		},
		move: (action) => busy(() => step(action)),
		stop: async () => {
			await opening?.catch(() => {});
			await deck?.stop();
		},
	};
}
