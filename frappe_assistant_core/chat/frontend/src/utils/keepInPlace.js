import { nextTick } from "vue";

const scrolls = (element) => /auto|scroll/.test(getComputedStyle(element).overflowY);

/**
 * Makes `change`, then scrolls so that `element` stays where it was on screen, as far as its
 * scrolling ancestor can. For a change that opens or closes content above the element.
 */
export async function keepInPlace(element, change) {
	const before = element.getBoundingClientRect().top;
	change();
	await nextTick();
	let scroller = element.parentElement;
	while (scroller && !scrolls(scroller)) scroller = scroller.parentElement;
	scroller?.scrollBy(0, element.getBoundingClientRect().top - before);
}
