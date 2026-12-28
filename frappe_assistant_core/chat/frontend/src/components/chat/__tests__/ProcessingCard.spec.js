import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";
import ProcessingCard from "../ProcessingCard.vue";

// Live-bug repro: the card received one chronological `blocks` array and split
// it into two independent lists, grouped by kind, so a 26-tool turn read as a
// wall of rows in an order the work never happened in.
function mountCard(blocks) {
	return mount(ProcessingCard, {
		props: { blocks, isExpanded: true, isStreaming: false, messageIndex: 0 },
	});
}

const QUOTE = {
	type: "tool_call",
	id: "c1",
	tool_name: "create_document",
	input: { doctype: "Quotation" },
	status: "success",
	result: { success: true, name: "QTN-0001" },
};

const SUBMIT = {
	type: "tool_call",
	id: "c2",
	tool_name: "document_action",
	input: { doctype: "Quotation", name: "QTN-0001", action: "submit" },
	status: "success",
	result: { success: true },
};

describe("ProcessingCard chronology", () => {
	it("renders rows in the order the blocks arrived, not grouped by kind", () => {
		// A non-tool block has to sit BETWEEN the tools for this to bite —
		// grouping by kind preserves the relative order of the tools themselves,
		// so a tool-only fixture passes under the very bug this test names.
		const wrapper = mountCard([
			QUOTE,
			{ type: "thinking", id: "th1", content: "now submit it" },
			SUBMIT,
		]);

		const sequence = wrapper
			.findAll(".processing-stream > *")
			.map((n) =>
				n.find(".timeline-label").exists() ? n.find(".timeline-label").text() : "thinking"
			);

		expect(sequence).toEqual([
			"Created Quotation QTN-0001",
			"thinking",
			"Submitted Quotation QTN-0001",
		]);
	});

	it("still hides internal tool calls", () => {
		const wrapper = mountCard([
			{ ...QUOTE, id: "c9", tool_name: "get_skill", isInternal: true },
		]);

		expect(wrapper.findAll(".timeline-label")).toHaveLength(0);
	});
});

describe("ProcessingCard with nothing to show", () => {
	// Every block filtered out leaves the summary header as the only content.
	// An openable card whose body is empty reads as a broken control.
	it("offers no body or chevron when every tool is internal", () => {
		const wrapper = mountCard([
			{ ...QUOTE, id: "c9", tool_name: "get_skill", isInternal: true },
			{ ...QUOTE, id: "c10", tool_name: "workspace_read_file", isInternal: true },
		]);

		expect(wrapper.find(".processing-card-content").exists()).toBe(false);
		expect(wrapper.find(".processing-chevron").exists()).toBe(false);
		expect(wrapper.find(".processing-summary").exists()).toBe(true);

		// Not merely bodyless — not a control at all, so it is neither focusable
		// nor announced as a collapsed disclosure that opens nothing.
		const header = wrapper.find(".processing-card-header");
		expect(header.element.tagName).toBe("DIV");
		expect(header.attributes("aria-expanded")).toBeUndefined();
	});
});

describe("ProcessingCard tool rows", () => {
	// The Quiet Ledger spec (§3.2) mandates the touched record be emphasized so
	// the row is scannable; buildTimelineRows computed `target` but both
	// renderers flattened it back into one undifferentiated string.
	it("emphasises the record a tool touched", () => {
		const wrapper = mountCard([QUOTE]);

		const label = wrapper.find(".timeline-label");
		expect(label.find("strong").text()).toBe("Quotation QTN-0001");
		expect(label.text()).toBe("Created Quotation QTN-0001");
	});

	it("keeps the words that follow the emphasised part", () => {
		const search = { type: "tool_call", id: "q1", tool_name: "search", input: { query: "chairs" }, status: "success" };

		const label = mountCard([search]).find(".timeline-label");
		expect(label.find("strong").text()).toBe("chairs");
		expect(label.text()).toBe("Searched for “chairs”");
	});

	it("opens a step onto the call's details", async () => {
		const wrapper = mountCard([QUOTE]);
		expect(wrapper.find(".timeline-drawer").exists()).toBe(false);

		await wrapper.find(".timeline-line").trigger("click");

		expect(wrapper.find(".timeline-drawer .tool-details").exists()).toBe(true);
	});
});

// A stopped turn persists a tool block that never got its result as `running`,
// so after a reload its row kept spinning on a turn that had ended.
describe("ProcessingCard on a turn that has ended", () => {
	const LEFT_RUNNING = {
		type: "tool_call",
		id: "r1",
		tool_name: "list_documents",
		input: { doctype: "Sales Invoice" },
		status: "running",
		startTime: "2026-07-20T09:00:00.000Z",
		endTime: null,
	};

	it("stops presenting a tool left running as in flight", () => {
		const row = mountCard([LEFT_RUNNING]).find(".timeline-row");

		expect(row.classes()).toContain("timeline-stopped");
		expect(row.find(".chip-spinner").exists()).toBe(false);
		expect(row.find(".timeline-label").text()).toBe("Looked up Sales Invoice");
	});

	it("keeps the spinner while the turn is still streaming", () => {
		const wrapper = mount(ProcessingCard, {
			props: { blocks: [LEFT_RUNNING], isExpanded: true, isStreaming: true, messageIndex: 0 },
		});

		expect(wrapper.find(".timeline-row .chip-spinner").exists()).toBe(true);
		expect(wrapper.find(".timeline-label").text()).toBe("Looking up Sales Invoice");
	});
});

describe("ProcessingCard header while streaming", () => {
	const running = (tool_name, extra) => ({ type: "tool_call", id: "s1", tool_name, status: "running", ...extra });
	const header = (block, isExpanded) =>
		mount(ProcessingCard, {
			props: { blocks: [block], isExpanded, isStreaming: true, messageIndex: 0 },
		}).find(".processing-summary");

	it("names the step while collapsed and leaves it to the rows once open", () => {
		const block = running("list_documents", { input: { doctype: "Item" } });

		expect(header(block, false).text()).toBe("Looking up Item");
		expect(header(block, true).text()).toBe("Working");
	});

	// An expanded card with only internal tools has no body, so "Working" would point at nothing.
	it("keeps naming the work when there are no rows to open", () => {
		expect(header(running("get_skill", { isInternal: true }), true).text()).toBe("Preparing...");
	});
});

describe("ProcessingCard failed step", () => {
	it("failed step shows the plain reason", () => {
		const wrapper = mountCard([
			{ ...QUOTE, status: "error", result: { success: false, error: "Server scripts are disabled. Ask an admin." } },
		]);
		expect(wrapper.find(".timeline-reason").text()).toBe("Server scripts are disabled.");
	});

	it("shows no reason line when the failure carries no message", () => {
		const wrapper = mountCard([{ ...QUOTE, status: "error", result: '{"succ' }]);
		expect(wrapper.find(".timeline-reason").exists()).toBe(false);
	});
});


describe("ProcessingCard shimmer", () => {
	// A turn mid-stream: blockHandlers pushes a thinking block that stays streaming until it ends,
	// and a tool call that stays `running` until its result arrives.
	const THINKING = { type: "thinking", id: "th1", content: "checking", isStreaming: true };
	const RUNNING = { type: "tool_call", id: "c1", tool_name: "list_documents", input: { doctype: "Item" }, status: "running" };

	const card = (props) =>
		mount(ProcessingCard, {
			props: { blocks: [THINKING, RUNNING], isStreaming: true, isExpanded: false, messageIndex: 0, ...props },
		});
	const moving = (wrapper) => ({
		header: wrapper.find(".processing-summary .is-active").exists(),
		step: wrapper.find(".timeline-label .is-active").exists(),
		thinking: wrapper.find(".thinking-summary .is-active").exists(),
	});

	it("moves the header while the card is collapsed", () => {
		expect(moving(card())).toEqual({ header: true, step: false, thinking: false });
	});

	it("moves the rows instead of the header once they are on screen", () => {
		expect(moving(card({ isExpanded: true }))).toEqual({ header: false, step: true, thinking: true });
	});

	it("moves the header of an open card that has no rows to show", () => {
		const wrapper = card({ isExpanded: true, blocks: [{ ...RUNNING, tool_name: "get_skill", isInternal: true }] });
		expect(moving(wrapper).header).toBe(true);
	});

	it("keeps everything still while the turn waits on the person", () => {
		const still = { header: false, step: false, thinking: false };
		expect(moving(card({ isStreaming: false, waitingOn: "approval" }))).toEqual(still);
		expect(moving(card({ isStreaming: false, waitingOn: "approval", isExpanded: true }))).toEqual(still);
	});
});

describe("ProcessingCard helper rows", () => {
	const DELEGATE = {
		type: "tool_call",
		id: "d1",
		tool_name: "delegate",
		isInternal: true,
		status: "running",
		input: { tasks: [{ task_id: "t-1" }, { task_id: "t-2" }, { task_id: "t-3" }] },
		result: null,
	};
	// The plan block as AR sends it while the call runs.
	const PLAN = {
		type: "plan",
		id: "p1",
		tasks: [
			{ id: "t-1", title: "Invoices", status: "done", helper: true },
			{ id: "t-2", title: "Orders", status: "running", helper: true },
			{ id: "t-3", title: "Stock", status: "pending" },
		],
	};

	// Mounted with no Pinia: the card and its rows read no store.
	it("shows one row for each helper under a chevron", () => {
		const wrapper = mount(ProcessingCard, {
			props: {
				blocks: [QUOTE, DELEGATE],
				turnBlocks: [QUOTE, DELEGATE, PLAN],
				isExpanded: true,
				isStreaming: true,
				messageIndex: 0,
				taskActivity: { "t-2": "Reading Sales Order list…" },
			},
		});

		expect(wrapper.find(".processing-chevron").exists()).toBe(true);
		expect(wrapper.findAll(".helper-title").map((n) => n.text())).toEqual(["Invoices", "Orders", "Stock"]);
		expect(wrapper.findAll(".helper-note").map((n) => n.text())).toEqual([
			"Reading Sales Order list…",
			"Waiting to start",
		]);
		// One entry for the helpers, where the delegate call sits.
		expect(wrapper.findAll(".processing-stream > *")).toHaveLength(2);
		expect(wrapper.find(".processing-stream > :last-child .helper-title").exists()).toBe(true);
	});

	it("holds every delegate call of the card in one list", () => {
		const again = { ...DELEGATE, id: "d2", input: { tasks: [{ task_id: "t-4" }] } };
		const wrapper = mount(ProcessingCard, {
			props: { blocks: [DELEGATE, QUOTE, again], isExpanded: true, isStreaming: true, messageIndex: 0 },
		});

		expect(wrapper.findAll(".helper-rows")).toHaveLength(1);
		expect(wrapper.findAll(".helper-title")).toHaveLength(4);
		expect(wrapper.find(".processing-stream > :first-child .helper-title").exists()).toBe(true);
	});

	it("has no helper list when the call names no task", () => {
		const wrapper = mountCard([{ ...DELEGATE, input: {} }]);

		expect(wrapper.find(".processing-card-header").exists()).toBe(true);
		expect(wrapper.find(".processing-chevron").exists()).toBe(false);
		expect(wrapper.find(".helper-rows").exists()).toBe(false);
	});
});
