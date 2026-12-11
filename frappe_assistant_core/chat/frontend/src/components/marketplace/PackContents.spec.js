import { describe, expect, it } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import PackContents from "./PackContents.vue";

const RAW = "https://raw.githubusercontent.com/acme/packs/c1/packs/ops/pages/board/";
const SHOTS = [`${RAW}preview.png`, `${RAW}preview-2.png`, `${RAW}preview-3.png`];

const page = (over = {}) => ({
	slug: "board",
	title: "ToDo board",
	description: "Todos by status.",
	describe: ["Reads ToDo"],
	missing: [],
	preview_urls: SHOTS,
	source_url: "https://github.com/acme/packs/tree/c1/packs/ops/pages/board",
	...over,
});
const contents = (over = {}) => ({
	items: [
		{ kind: "skills", key: "review", title: "Daily review", description: "Walk through the day." },
		{ kind: "prompts", key: "sum", title: "Summarise todos", description: "Summarise open todos." },
	],
	pages: [page()],
	...over,
});

const mountContents = (preview = contents()) => mount(PackContents, { props: { preview }, attachTo: document.body });
const mainShot = (w) => w.find('[data-test="page-preview"]');

describe("PackContents", () => {
	it("shows the pages before what the assistant gains", () => {
		const w = mountContents();
		const html = w.html();
		expect(html.indexOf('data-test="section-pages"')).toBeLessThan(html.indexOf('data-test="section-assistant"'));
		w.unmount();
	});

	it("lists skills and prompts together, each tagged with what it is", () => {
		const w = mountContents();
		const rows = w.findAll('[data-test="section-assistant"] li');
		expect(rows.map((row) => row.find('[data-test="item-kind"]').text())).toEqual(["Skill", "Prompt"]);
		expect(rows[0].text()).toContain("Walk through the day.");
		expect(rows[1].text()).toContain("Summarise todos");
		expect(w.find('[data-test="section-skills"]').exists()).toBe(false);
		w.unmount();
	});

	it("keeps pages out of what the assistant gains: they have their own section", () => {
		const items = [...contents().items, { kind: "pages", key: "board", title: "ToDo board" }];
		const w = mountContents(contents({ items }));
		const section = w.find('[data-test="section-assistant"]');
		expect(section.findAll("li")).toHaveLength(2);
		expect(section.find("h2").text()).toContain("2");
		w.unmount();
	});

	it("leaves out the assistant section when the pack only has pages", () => {
		const w = mountContents(contents({ items: [] }));
		expect(w.find('[data-test="section-assistant"]').exists()).toBe(false);
		w.unmount();
	});

	it("shows a page's first screenshot large, and switches to another from its thumbnails", async () => {
		const w = mountContents();
		expect(mainShot(w).attributes("src")).toBe(SHOTS[0]);
		const thumbs = w.findAll('[data-test="preview-thumb"]');
		expect(thumbs).toHaveLength(3);
		await thumbs[1].trigger("click");
		expect(mainShot(w).attributes("src")).toBe(SHOTS[1]);
		expect(thumbs[1].attributes("aria-pressed")).toBe("true");
		w.unmount();
	});

	it("shows no thumbnails for a page with one screenshot", () => {
		const w = mountContents(contents({ pages: [page({ preview_urls: [SHOTS[0]] })] }));
		expect(w.findAll('[data-test="preview-thumb"]')).toHaveLength(0);
		w.unmount();
	});

	it("opens the screenshot full size", async () => {
		const w = mountContents();
		await w.find('[data-test="preview-open"]').trigger("click");
		await flushPromises();
		expect(document.body.querySelector('[data-test="preview-full"]').getAttribute("src")).toBe(SHOTS[0]);
		w.unmount();
	});

	it("says when the author gave a page no screenshot", () => {
		const w = mountContents(contents({ pages: [page({ preview_urls: [] })] }));
		expect(w.find('[data-test="preview-missing"]').exists()).toBe(true);
		expect(mainShot(w).exists()).toBe(false);
		w.unmount();
	});
});
