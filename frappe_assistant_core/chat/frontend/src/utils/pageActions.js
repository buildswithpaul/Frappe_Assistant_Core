/**
 * One step of a page test: find an element under the page's root and click, fill or select it.
 */

import { __ } from "@/utils/i18n";

function hiddenByStyle(el) {
	// Walked by hand because jsdom has no layout, so getClientRects is empty for every element.
	for (let node = el; node && node.nodeType === Node.ELEMENT_NODE; node = node.parentElement) {
		if (node.hidden) return true;
		const style = node.ownerDocument.defaultView.getComputedStyle(node);
		if (style.display === "none" || style.visibility === "hidden") return true;
	}
	return false;
}

function isHidden(el) {
	return typeof el.checkVisibility === "function"
		? !el.checkVisibility({ visibilityProperty: true })
		: hiddenByStyle(el);
}

const fire = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

/**
 * @param {Element | ShadowRoot} root
 * @param {{action: "click" | "fill" | "select", selector: string, text?: string, value?: string}} step
 * @returns {{found: boolean, hidden?: true, error?: string}}
 */
export function act(root, { action, selector, text, value }) {
	let matches;
	try {
		matches = [...root.querySelectorAll(selector)];
	} catch (e) {
		return { found: false, error: e.message };
	}
	if (text != null) matches = matches.filter((el) => el.textContent.trim() === text);
	if (!matches.length) return { found: false };
	// A hidden twin earlier in the document (a form's own "Mark fixed") must not shadow the visible one.
	const el = matches.find((candidate) => !isHidden(candidate));
	if (!el) return { found: true, hidden: true };

	if (action === "click") el.click();
	else if (action === "fill") {
		el.value = value;
		fire(el, "input");
		fire(el, "change");
	} else if (action === "select") {
		// Setting a value no option has leaves a <select> blank, so the step would only look done.
		if (el instanceof HTMLSelectElement && ![...el.options].some((option) => option.value === value))
			return { found: true, error: __("This list has no option with the value {0}.", [JSON.stringify(value)]) };
		el.value = value;
		fire(el, "change");
	}
	return { found: true };
}
