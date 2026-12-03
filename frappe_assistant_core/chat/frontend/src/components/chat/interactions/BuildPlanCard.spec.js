import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";

import { Button } from "@/ui/fui";
import BuildPlanCard from "./BuildPlanCard.vue";
import { PLAN_ID, planBlock } from "./buildPlan.testdata";

const buttonsOf = (wrapper) => wrapper.findAll(".ix-actions button");

describe("BuildPlanCard", () => {
	it("shows the summary", () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		expect(wrapper.find(".plan-summary").text()).toBe(
			"Track customer regions and show them on a Sales workspace.",
		);
	});

	it("lists the changes that go live first, under a Goes live marker", () => {
		// AR sent the dormant change first; the card still leads with the live one.
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		const groups = wrapper.findAll(".plan-group");
		expect(groups.map((g) => g.find(".plan-group-label").text())).toEqual(["Goes live", "Stays dormant"]);
		expect(groups[0].classes()).toContain("plan-group-live");
		expect(groups[0].find(".change-doctype").text()).toBe("Workspace");
		expect(groups[1].find(".change-doctype").text()).toBe("Custom Field");
	});

	it("shows each change's action, record and sentence", () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		const [live, dormant] = wrapper.findAll(".plan-change");
		expect(live.find(".change-action").text()).toBe("Create");
		expect(live.find(".change-record").text()).toBe("Sales Regions");
		expect(live.find(".change-description").text()).toBe("Adds a Sales Regions workspace to the sidebar.");
		// A record not yet named reads out its identity.
		expect(dormant.find(".change-record").text()).toBe("Customer · region");
	});

	it("approves with the plan's id", async () => {
		const block = planBlock();
		const wrapper = mount(BuildPlanCard, { props: { block } });
		await wrapper.find(".ix-actions .ql-btn-approve").trigger("click");
		expect(wrapper.emitted("approve")).toEqual([
			[block.id, [{ interruptId: "int-plan", response: { decision: "approve", plan_id: PLAN_ID } }]],
		]);
	});

	it("asks for changes without answering the card", async () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		await wrapper.find(".ix-actions .ql-btn-reject").trigger("click");
		expect(wrapper.emitted("ask-for-changes")).toHaveLength(1);
		expect(wrapper.emitted("approve")).toBeUndefined();
	});

	it("takes no more clicks once decided", () => {
		// recordInteractionDecision sets `decision` on the click, before the resume is sent.
		const block = { ...planBlock(), decision: { resolution: "approved" } };
		const wrapper = mount(BuildPlanCard, { props: { block } });
		expect(buttonsOf(wrapper).map((b) => b.attributes("disabled"))).toEqual(["", ""]);
	});

	it("shows the mockup only when the plan has one", () => {
		expect(mount(BuildPlanCard, { props: { block: planBlock() } }).find("iframe").exists()).toBe(false);
		const withMockup = mount(BuildPlanCard, {
			props: { block: planBlock({ mockup_html: "<div class='mk-page'>Hi</div>" }) },
		});
		expect(withMockup.find("iframe").attributes("srcdoc")).toContain("<div class='mk-page'>Hi</div>");
	});

	it("its buttons are frappe-ui Buttons carrying the hook classes", () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		const approve = wrapper.findAllComponents(Button).find((b) => b.classes().includes("ql-btn-approve"));
		const reject = wrapper.findAllComponents(Button).find((b) => b.classes().includes("ql-btn-reject"));
		expect(approve.element.tagName).toBe("BUTTON");
		expect(approve.props("variant")).toBe("solid");
		expect(reject.props("variant")).toBe("subtle");
	});

	it("a double click on approve emits once", async () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock() } });
		const approve = wrapper.find(".ql-btn-approve");
		approve.element.click();
		approve.element.click();
		await flushPromises();
		expect(wrapper.emitted("approve")).toHaveLength(1);
	});

	it("only the button pressed shows a spinner while the answer is sent", async () => {
		const wrapper = mount(BuildPlanCard, { props: { block: planBlock(), submitting: false } });
		const spinning = () => wrapper.findAllComponents(Button).filter((b) => b.props("loading")).map((b) => b.text());
		expect(spinning()).toEqual([]);
		await wrapper.find(".ql-btn-approve").trigger("click");
		await wrapper.setProps({ submitting: true });
		expect(spinning()).toEqual(["Approve plan"]);
	});
});
