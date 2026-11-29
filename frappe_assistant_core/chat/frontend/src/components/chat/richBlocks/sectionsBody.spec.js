import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";
import AccordionBlock from "./AccordionBlock.vue";
import TabsBlock from "./TabsBlock.vue";
import { parseSections } from "./sectionsBody";

// Seen on a demo site: the model wrote a tabs fence as a JSON list, as it does for callouts and
// metrics, and the block showed one tab whose title was the whole JSON.
const DEMO_BODY = JSON.stringify([
	{
		label: "1. Revenue entry (money side)",
		content: "| Account | Debit | Credit |\n|---|---|---|\n| Debtors - MTRD | **1,000** | |",
	},
	{ label: "2. Stock entry (goods side)", content: "Dr Cost of Goods Sold / Cr Stock in Hand" },
]);

const HEADING_BODY = [
	"## This Month",
	"Revenue: ₹14,25,000 | Orders: 47",
	"",
	"## Last Month",
	"Revenue: ₹12,10,000 | Orders: 41",
].join("\n");

describe("parseSections", () => {
	it("reads a JSON list of label and content", () => {
		expect(parseSections(DEMO_BODY)).toEqual([
			{
				title: "1. Revenue entry (money side)",
				content: "| Account | Debit | Credit |\n|---|---|---|\n| Debtors - MTRD | **1,000** | |",
			},
			{ title: "2. Stock entry (goods side)", content: "Dr Cost of Goods Sold / Cr Stock in Hand" },
		]);
	});

	it("reads the documented form: a heading per section with its text under it", () => {
		expect(parseSections(HEADING_BODY)).toEqual([
			{ title: "This Month", content: "Revenue: ₹14,25,000 | Orders: 47" },
			{ title: "Last Month", content: "Revenue: ₹12,10,000 | Orders: 41" },
		]);
	});

	it("reads other key names and a list held under tabs, sections or items", () => {
		const body = JSON.stringify({
			tabs: [
				{ title: "Draft", body: "Not posted yet" },
				{ name: "Submitted", text: "Posted to the ledger" },
				{ heading: "Cancelled", description: "Reversed" },
			],
		});
		expect(parseSections(body).map((s) => [s.title, s.content])).toEqual([
			["Draft", "Not posted yet"],
			["Submitted", "Posted to the ledger"],
			["Cancelled", "Reversed"],
		]);
		expect(parseSections(JSON.stringify({ sections: [{ label: "A", content: "a" }] }))).toEqual([
			{ title: "A", content: "a" },
		]);
	});

	it("reads an object mapping each title to its content", () => {
		const body = JSON.stringify({ "This Month": "₹14,25,000", "Last Month": "₹12,10,000" });
		expect(parseSections(body)).toEqual([
			{ title: "This Month", content: "₹14,25,000" },
			{ title: "Last Month", content: "₹12,10,000" },
		]);
	});

	it("joins a list of lines given as content", () => {
		const body = JSON.stringify([{ label: "Checks", content: ["- Rates match", "- Qty matches"] }]);
		expect(parseSections(body)).toEqual([{ title: "Checks", content: "- Rates match\n- Qty matches" }]);
	});

	it("reads JSON it cannot use as headings, keeping the text visible", () => {
		expect(parseSections('[{"label": "broken"')).toEqual([{ title: '[{"label": "broken"', content: "" }]);
	});
});

describe("TabsBlock", () => {
	const tabTitles = (wrapper) => wrapper.findAll(".tab-btn").map((el) => el.text());

	it("shows a JSON list as tabs, with the content rendered as markdown", () => {
		const wrapper = mount(TabsBlock, { props: { body: DEMO_BODY } });

		expect(tabTitles(wrapper)).toEqual(["1. Revenue entry (money side)", "2. Stock entry (goods side)"]);
		expect(wrapper.find(".tab-panel table").exists()).toBe(true);
		expect(wrapper.find(".tab-panel strong").text()).toBe("1,000");
		expect(wrapper.text()).not.toContain('"label"');
	});

	it("opens the tab named by the default attribute", () => {
		const wrapper = mount(TabsBlock, { props: { body: HEADING_BODY, defaultTab: "last month" } });

		expect(tabTitles(wrapper)).toEqual(["This Month", "Last Month"]);
		expect(wrapper.find(".tab-panel").text()).toContain("₹12,10,000");
	});

	it("does not run a script written into a tab", () => {
		const body = JSON.stringify([{ label: "x", content: '<img src=x onerror="alert(1)">' }]);
		const wrapper = mount(TabsBlock, { props: { body } });

		expect(wrapper.find(".tab-panel").html()).not.toContain("onerror");
	});
});

describe("AccordionBlock", () => {
	it("shows a JSON list as sections, the first one open", () => {
		const wrapper = mount(AccordionBlock, { props: { body: DEMO_BODY } });

		expect(wrapper.findAll(".accordion-title").map((el) => el.text())).toEqual([
			"1. Revenue entry (money side)",
			"2. Stock entry (goods side)",
		]);
		expect(wrapper.findAll(".accordion-body")).toHaveLength(1);
		expect(wrapper.find(".accordion-body table").exists()).toBe(true);
		expect(wrapper.text()).not.toContain('"content"');
	});
});
