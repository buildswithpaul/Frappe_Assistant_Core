/**
 * The rows block for FAC Pages' tracker blocks: an expandable list with a stage strip, search
 * and a group filter. Header and rows share one grid so the columns line up; the grid scrolls
 * sideways inside .mk-rows-scroll, and on a narrow block each row stacks instead. Everything is set as text; Nodes are appended as they are.
 */
import { __ } from "@/utils/i18n";
import { drawStrip } from "@/utils/pageStages";

const TONES = ["neutral", "ok", "warn", "danger", "info"];

function el(tag, className, content) {
	const node = document.createElement(tag);
	if (className) node.className = className;
	if (content instanceof Node) node.append(content);
	else if (content != null) node.textContent = String(content);
	return node;
}

const textOf = (value) => (value instanceof Node ? value.textContent : String(value ?? ""));

function drawValue(value, align) {
	const cell = el("div", "mk-row-cell");
	if (align === "end") cell.style.alignItems = "flex-end";
	if (value instanceof Node || typeof value === "string" || typeof value === "number") {
		cell.append(value instanceof Node ? value : String(value));
		return cell;
	}
	if (!value) return cell;
	if (value.tone) {
		const tone = TONES.includes(value.tone) ? value.tone : "neutral";
		cell.append(el("span", `mk-badge mk-tone-${tone}`, value.text));
	} else if (value.text != null) {
		cell.append(value.text instanceof Node ? value.text : String(value.text));
	}
	if (value.sub) cell.append(el("div", "mk-row-cell-sub", value.sub));
	return cell;
}

function drawLines(lines) {
	const box = el("div", "mk-row-lines");
	for (const line of lines) {
		const parts = Array.isArray(line) ? line : [line];
		const item = el("div");
		for (const part of parts) item.append(part instanceof Node ? part : String(part));
		box.append(item);
	}
	return box;
}

export function rows(host, options) {
	const { lead, columns = [], stages, expand, emptyText, search } = options;
	const hasStages = Array.isArray(stages) && stages.length > 0;
	const template = [
		"minmax(200px, 2fr)",
		...(hasStages ? ["minmax(280px, 4fr)"] : []),
		...columns.map(() => "minmax(90px, 1fr)"),
	].join(" ");

	let data = options.rows || [];
	let filter = options.filter ?? null;
	let query = "";
	let generation = 0;
	let entries = [];

	const root = el("div", "mk-rows");
	const input = search === false ? null : el("input", "mk-rows-search");
	if (input) {
		input.type = "search";
		input.placeholder = typeof search === "string" ? search : __("Search");
		input.setAttribute("aria-label", input.placeholder);
		root.append(el("div", "mk-rows-head", input));
	}
	const grid = el("div");
	grid.style.setProperty("--mk-row-cols", template);
	// The kit widens the scrolled block with the stage count, so many stages never squash.
	if (hasStages) grid.style.setProperty("--mk-stages", String(stages.length));
	grid.style.setProperty(
		"--mk-row-cols-print",
		template.replaceAll(/minmax\(\d+px/g, "minmax(0"),
	);
	root.append(el("div", "mk-rows-scroll", grid));
	const empty = el("div", "mk-rows-empty", emptyText ?? __("Nothing to show."));
	root.append(empty);
	host.append(root);

	const makeRow = (row, { child = false } = {}) => {
		const node = el("div", child ? "mk-row mk-row-child" : "mk-row");
		const leadCell = el("div", "mk-row-lead");
		const text = el("div");
		text.append(el("div", "mk-row-title", row.title));
		if (row.sub) text.append(el("div", "mk-row-sub", row.sub));
		if (row.meta) text.append(el("div", "mk-row-sub", row.meta));
		leadCell.append(text);
		node.append(leadCell);
		const lines = child && row.lines?.length ? drawLines(row.lines) : null;
		if (hasStages) {
			const strip = el("div", "mk-row-strip");
			strip.style.minWidth = "0";
			strip.append(drawStrip(stages, row.cells || {}, { thin: child }));
			if (lines) strip.append(lines);
			node.append(strip);
		} else if (lines) {
			text.append(lines);
		}
		for (const column of columns)
			node.append(drawValue(row.values?.[column.key], column.align));
		return { node, leadCell };
	};

	const makeHeader = () => {
		const node = el("div", "mk-row");
		node.append(el("div", "mk-row-sub", lead?.label ?? ""));
		if (hasStages) {
			const strip = el("div", "mk-strip mk-row-strip");
			strip.style.setProperty("--mk-stages", String(stages.length));
			for (const stage of stages) {
				const label = el("span", "mk-row-sub mk-strip-label", stage.label);
				label.title = textOf(stage.label);
				strip.append(label);
			}
			node.append(strip);
		}
		for (const column of columns) {
			const cell = el("div", "mk-row-sub", column.label);
			if (column.align === "end") cell.style.textAlign = "right";
			node.append(cell);
		}
		return node;
	};

	const matches = (entry) => {
		if (filter != null && !(entry.row.groups || []).includes(filter)) return false;
		const hay = (entry.row.search ?? textOf(entry.row.title)).toLowerCase();
		return query
			.split(/\s+/)
			.filter(Boolean)
			.every((term) => hay.includes(term));
	};

	const applyVisibility = () => {
		let shown = 0;
		for (const entry of entries) {
			entry.group.hidden = !matches(entry);
			if (!entry.group.hidden) shown += 1;
		}
		empty.hidden = shown > 0;
	};

	const setOpen = (entry, open) => {
		entry.open = open;
		entry.toggle?.setAttribute("aria-expanded", String(open));
		for (const child of entry.children) child.hidden = !open;
	};

	const load = async (entry, token) => {
		entry.loading = true;
		entry.error?.remove();
		entry.error = null;
		try {
			const children = await expand(entry.row);
			if (token !== generation) return;
			entry.children = children.map((child) => makeRow(child, { child: true }).node);
			entry.group.append(...entry.children);
			entry.loaded = true;
			setOpen(entry, entry.open);
		} catch {
			if (token !== generation) return;
			entry.error = el("div", "mk-rows-error", __("These lines could not be loaded."));
			entry.group.append(entry.error);
			setOpen(entry, false);
		} finally {
			if (token === generation) entry.loading = false;
		}
	};

	const onToggle = (entry) => {
		if (entry.open) return setOpen(entry, false);
		setOpen(entry, true);
		// Lines still loading show when they arrive (load opens them as entry.open says).
		if (entry.loaded || entry.loading) return;
		entry.error?.remove();
		entry.error = null;
		load(entry, generation);
	};

	const draw = () => {
		generation += 1;
		entries = data.map((row) => {
			const group = el("div", "mk-row-group");
			const { node, leadCell } = makeRow(row);
			group.append(node);
			const entry = {
				row,
				group,
				children: [],
				open: false,
				loaded: false,
				loading: false,
				error: null,
				toggle: null,
			};
			if (row.expandable && expand) {
				const toggle = el("button", "mk-row-toggle", row.toggleLabel ?? __("Lines"));
				toggle.type = "button";
				toggle.setAttribute("aria-expanded", "false");
				toggle.addEventListener("click", () => onToggle(entry));
				leadCell.prepend(toggle);
				entry.toggle = toggle;
			}
			return entry;
		});
		grid.replaceChildren(makeHeader(), ...entries.map((entry) => entry.group));
		applyVisibility();
	};

	if (input) {
		input.addEventListener("input", () => {
			query = input.value.toLowerCase();
			applyVisibility();
		});
	}

	draw();
	return {
		update(next) {
			data = next || [];
			draw();
		},
		setFilter(key) {
			filter = key ?? null;
			applyVisibility();
		},
	};
}
