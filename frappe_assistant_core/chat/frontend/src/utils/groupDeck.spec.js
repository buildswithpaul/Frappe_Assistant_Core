import { describe, expect, it, vi } from "vitest";

import { groupDeck } from "./groupDeck";

// A page's deck as pagePresent.js makes one: start() and show(i) answer {index, count, titles}.
function pageDeck(name, sections, log) {
	let index = 0;
	const state = () => ({ index, count: sections, titles: Array.from({ length: sections }, (_, i) => `${name} ${i + 1}`) });
	return {
		start: () => (log.push([name, "start"]), (index = 0), state()),
		show: (i) => (log.push([name, "show", i]), (index = Math.min(Math.max(i, 0), sections - 1)), state()),
		stop: () => log.push([name, "stop"]),
	};
}

const TITLES = ["Sales Dashboard", "Collections Desk", "Customer 360"];
const SECTIONS = [3, 2, 1];

function group({ start = 0, sections = SECTIONS, open } = {}) {
	const log = [];
	const opened = [];
	const deck = groupDeck({
		count: sections.length,
		start,
		titleOf: (i) => TITLES[i],
		open:
			open ||
			((i) => {
				opened.push(i);
				return Promise.resolve(pageDeck(TITLES[i], sections[i], log));
			}),
	});
	return { deck, log, opened };
}

describe("groupDeck", () => {
	it("starts on the given page's first section", async () => {
		const { deck, opened } = group({ start: 1 });
		const state = await deck.start();
		expect(opened).toEqual([1]);
		expect(state.label).toBe("Collections Desk · 1 of 2");
		expect(state.hasPrev).toBe(true);
	});

	it("next on a page's last section opens the next page at its first section", async () => {
		const { deck, log, opened } = group({ start: 1 });
		await deck.start();
		await deck.move("next");
		const state = await deck.move("next");
		expect(opened).toEqual([1, 2]);
		expect(log).toContainEqual(["Collections Desk", "stop"]);
		expect(state.label).toBe("Customer 360 · 1 of 1");
	});

	it("back on a page's first section opens the previous page at its last section", async () => {
		const { deck, log } = group({ start: 1 });
		await deck.start();
		const state = await deck.move("prev");
		expect(log).toContainEqual(["Sales Dashboard", "show", 2]);
		expect(state.label).toBe("Sales Dashboard · 3 of 3");
	});

	it("first and last go to the ends of the group", async () => {
		const { deck } = group({ start: 1 });
		await deck.start();
		expect((await deck.move("last")).label).toBe("Customer 360 · 1 of 1");
		expect((await deck.move("first")).label).toBe("Sales Dashboard · 1 of 3");
	});

	it("next on the last section of the last page stays, and so does back at the start", async () => {
		const { deck, opened } = group({ start: 2 });
		const end = await deck.start();
		expect(end.hasNext).toBe(false);
		expect((await deck.move("next")).label).toBe("Customer 360 · 1 of 1");
		expect(opened).toEqual([2]);
		const start = await deck.move("first");
		expect(start.hasPrev).toBe(false);
		expect((await deck.move("prev")).label).toBe("Sales Dashboard · 1 of 3");
	});

	it("ignores moves while a page opens", async () => {
		const log = [];
		let release;
		const open = vi.fn((i) =>
			i === 0
				? Promise.resolve(pageDeck(TITLES[0], 1, log))
				: new Promise((resolve) => (release = () => resolve(pageDeck(TITLES[i], 2, log))))
		);
		const { deck } = group({ open });
		await deck.start();
		const first = deck.move("next");
		const second = await deck.move("next");
		expect(second.label).toBe("Sales Dashboard · 1 of 1");
		// The next page is still loading: let its open begin, then let it finish.
		await new Promise((resolve) => setTimeout(resolve));
		release();
		expect((await first).label).toBe("Collections Desk · 1 of 2");
		expect(open).toHaveBeenCalledTimes(2);
	});

	it("a failed page is one slide, and next passes it", async () => {
		const log = [];
		const failed = { start: () => ({ index: 0, count: 1, titles: ["This page could not be shown."] }), show: () => failed.start(), stop: () => {} };
		const open = (i) => Promise.resolve(i === 1 ? failed : pageDeck(TITLES[i], SECTIONS[i], log));
		const { deck } = group({ start: 1, open });
		expect((await deck.start()).label).toBe("Collections Desk · 1 of 1");
		expect((await deck.move("next")).label).toBe("Customer 360 · 1 of 1");
	});

	it("stop stops the shown page's deck", async () => {
		const { deck, log } = group();
		await deck.start();
		await deck.stop();
		expect(log.at(-1)).toEqual(["Sales Dashboard", "stop"]);
	});

	it("counts sections a page's script added after it opened", async () => {
		const log = [];
		// The page drew one section at first; its script added a second once its data came.
		let sections = 1;
		const late = {
			start: () => ({ index: 0, count: sections, titles: [] }),
			show: (i) => ({ index: Math.min(Math.max(i, 0), sections - 1), count: sections, titles: [] }),
			stop: () => {},
		};
		const open = (i) => Promise.resolve(i === 0 ? late : pageDeck(TITLES[i], 1, log));
		const { deck } = group({ open });
		await deck.start();
		sections = 2;
		expect((await deck.move("next")).label).toBe("Sales Dashboard · 2 of 2");
		expect((await deck.move("next")).label).toBe("Collections Desk · 1 of 1");
	});
});
