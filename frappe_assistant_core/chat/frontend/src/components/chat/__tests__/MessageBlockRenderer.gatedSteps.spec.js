import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it } from "vitest";
import MessageBlockRenderer from "@/components/chat/MessageBlockRenderer.vue";
import BatchedApprovalCard from "@/components/chat/interactions/BatchedApprovalCard.vue";

// A call held at an approval card is `running` in its block but has not started. The renderer puts
// a pending card at the top level, outside the processing card that holds its call.
const call = (id, tool_name, input = {}) => ({ type: "tool_call", id, tool_name, input, status: "running" });
const pendingCard = (id, tool_name, level) => ({
	type: "interaction",
	id,
	interactionType: "approval",
	tool_name,
	input: {},
	interrupts: level ? [{ id: `i_${id}`, reason: { type: "approval", level } }] : [],
	status: "pending",
});

// The card itself is stubbed: it fetches an email's preview, and nothing here reads it.
const render = (blocks, isStreaming) =>
	mount(MessageBlockRenderer, {
		props: { blocks, messageIndex: 0, isStreaming },
		global: { stubs: { InteractionCard: true } },
	});
const header = (wrapper) => wrapper.find(".processing-card-header");
const rowLabels = (wrapper) => wrapper.findAll(".timeline-label").map((label) => label.text());
const shimmering = (wrapper) => wrapper.findAll(".shimmer-text.is-active").map((el) => el.text());

beforeEach(() => setActivePinia(createPinia()));

describe("MessageBlockRenderer rows of a turn paused at a card", () => {
	async function openRows(blocks) {
		const wrapper = render(blocks, false);
		await header(wrapper).trigger("click");
		return rowLabels(wrapper);
	}

	it.each([
		["send_email", "Send Email"],
		["run_script", "Run Script"],
	])("reads the bare name for a gated %s call", async (tool, name) => {
		expect(await openRows([call("a", tool), pendingCard("a", tool)])).toEqual([name]);
	});

	it("reads the bare names for the calls behind one batched card", async () => {
		const blocks = [
			call("a", "run_script"),
			call("b", "run_python_code"),
			pendingCard("a", "run_script", "R2"),
			pendingCard("b", "run_python_code", "R2"),
		];

		expect(render(blocks, false).findComponent(BatchedApprovalCard).exists()).toBe(true);
		expect(await openRows(blocks)).toEqual(["Run Script", "Run Python Code"]);
	});
});

// `approval_required` adds the card mid-stream; the message streams on until `stream_complete`.
describe("MessageBlockRenderer while a card arrives on a streaming turn", () => {
	const GATED = [call("a", "send_email"), pendingCard("a", "send_email")];

	it("shimmers nothing and says it waits, not that the step is done", () => {
		const wrapper = render(GATED, true);

		expect(shimmering(wrapper)).toEqual([]);
		expect(header(wrapper).text()).toBe("Waiting for your approval…");
		const icon = wrapper.find(".processing-status-icon");
		expect(icon.classes()).toContain("status-waiting");
		expect(icon.classes()).not.toContain("status-complete");
		expect(icon.classes()).not.toContain("status-active");
	});

	// Parallel calls: one is gated, the other runs.
	it("keeps the call that needs no approval moving", async () => {
		const wrapper = render(
			[call("b", "list_documents", { doctype: "Item" }), ...GATED],
			true
		);

		expect(header(wrapper).text()).toBe("Working");
		expect(shimmering(wrapper)).toEqual(["Looking up Item"]);

		await header(wrapper).trigger("click");

		expect(shimmering(wrapper)).toEqual(["Looking up Item"]);
		expect(header(wrapper).text()).toBe("Looking up Item");
	});
});
