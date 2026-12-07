import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";
import MessageBlockRenderer from "@/components/chat/MessageBlockRenderer.vue";
import PlanSummaryCard from "@/components/chat/interactions/PlanSummaryCard.vue";

function mountRenderer(blocks) {
	return mount(MessageBlockRenderer, {
		props: { blocks, messageIndex: 0 },
		global: {
			stubs: {
				ProcessingCard: true,
				ProcessingIndicator: true,
				SourcesBlock: true,
				GeneratedDocumentsBlock: true,
				WorkflowCreatedBlock: true,
				MockupFrame: true,
			},
		},
	});
}

// AR's propose_build_plan result in auto-approve mode, as the stored tool_call block keeps it.
const planResult = [
	{
		text: JSON.stringify({
			auto_approved_plan: {
				plan_id: "p1",
				summary: "A downtime tracker for the plant floor",
				changes: [
					{ doctype: "FAC Page", action: "create", name: "downtime", description: "The tracker", goes_live: false },
					{ doctype: "FAC Page", action: "update", name: "downtime", description: "Publish it", goes_live: true },
				],
			},
			message: "Carry out the listed changes",
		}),
	},
];
const planTool = { type: "tool_call", id: "t1", tool_name: "propose_build_plan", status: "success", isInternal: true, result: planResult };

describe("a plan shown without asking", () => {
	it("renders the plan summary with no buttons", () => {
		const wrapper = mountRenderer([planTool, { type: "text", id: "x", content: "Building it now." }]);
		const card = wrapper.findComponent(PlanSummaryCard);
		expect(card.exists()).toBe(true);
		expect(card.text()).toContain("A downtime tracker for the plant floor");
		expect(card.text()).toContain("Publish it");
		expect(card.text()).toContain("Publishing still asks");
		expect(card.findAll("button")).toHaveLength(0);
	});

	it("a plan the user was asked about shows no summary of its own", () => {
		const asked = { ...planTool, result: [{ text: "The user approved the plan." }] };
		expect(mountRenderer([asked]).findComponent(PlanSummaryCard).exists()).toBe(false);
	});
});
