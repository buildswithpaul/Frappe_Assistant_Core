/**
 * Summary tiles and the legend for FAC Pages' tracker blocks.
 *
 * summary draws one tile per entry; with onSelect the tiles are toggle buttons (one selected at
 * a time), otherwise plain boxes. legend draws a swatch and label per state or tone.
 * Everything is set as text.
 */
import { STAGE_STATES } from "@/utils/pageStages";

const TONES = ["neutral", "ok", "warn", "danger", "info"];

function div(className, text) {
	const node = document.createElement("div");
	node.className = className;
	if (text !== undefined) node.textContent = text;
	return node;
}

export function summary(el, tiles, { onSelect } = {}) {
	const root = div("mk-summary");
	el.append(root);
	let selected = null;

	const mark = () => {
		for (const tile of root.children) {
			const on = tile.dataset.key === selected;
			tile.classList.toggle("is-selected", on);
			if (onSelect) tile.setAttribute("aria-pressed", String(on));
		}
	};

	const toggle = (key) => {
		selected = selected === key ? null : key;
		mark();
		onSelect(selected);
	};

	const draw = (list) => {
		const nodes = list.map(({ key, label, value, note, tone }) => {
			const tile = document.createElement(onSelect ? "button" : "div");
			tile.className = `mk-tile mk-tone-${TONES.includes(tone) ? tone : "neutral"}`;
			tile.dataset.key = String(key);
			if (onSelect) {
				tile.type = "button";
				tile.addEventListener("click", () => toggle(String(key)));
			}
			tile.append(div("mk-tile-label", label), div("mk-tile-value", String(value ?? "")));
			if (note) tile.append(div("mk-tile-note", note));
			return tile;
		});
		root.replaceChildren(...nodes);
		if (!nodes.some((tile) => tile.dataset.key === selected)) selected = null;
		mark();
	};

	draw(tiles);
	return {
		update: draw,
		select(key) {
			selected = key == null ? null : String(key);
			mark();
		},
	};
}

export function legend(el, items) {
	const root = div("mk-legend");
	for (const { state, tone, label } of items) {
		const swatch = document.createElement("span");
		if (STAGE_STATES.includes(state)) swatch.className = `mk-stage mk-stage-${state}`;
		else if (TONES.includes(tone)) swatch.className = `mk-badge mk-tone-${tone}`;
		swatch.classList.add("mk-legend-swatch");
		const item = document.createElement("span");
		item.className = "mk-legend-item";
		item.append(swatch, document.createTextNode(label));
		root.append(item);
	}
	el.append(root);
	return root;
}
