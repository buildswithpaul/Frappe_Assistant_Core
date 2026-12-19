import { describe, it, expect } from "vitest";
import { mount } from "@vue/test-utils";
import FlowUsageNotice from "./FlowUsageNotice.vue";

const render = (flow) => mount(FlowUsageNotice, { props: { flow } });

describe("FlowUsageNotice", () => {
	it("renders nothing without a flow block", () => {
		expect(render(null).find('[data-test="flow-usage"]').exists()).toBe(false);
	});

	it("renders nothing when Flow is not connected", () => {
		const w = render({ connected: false, credits_used: 900, paused: true });
		expect(w.find('[data-test="flow-usage"]').exists()).toBe(false);
		expect(w.find('[data-test="flow-paused"]').exists()).toBe(false);
	});

	it("renders nothing for a stopped site even when its keys spent credits earlier", () => {
		// Production: Stop revokes the site key, so AR reports connected false with credits_used > 0.
		const w = render({ connected: false, credits_used: 12.5, paused: false });
		expect(w.find('[data-test="flow-usage"]').exists()).toBe(false);
	});

	it("says how many credits Flow used", () => {
		const w = render({ connected: true, credits_used: 3200 });
		expect(w.get('[data-test="flow-usage"]').text()).toContain("Flow used 3,200 credits this month");
		expect(w.find('[data-test="flow-paused"]').exists()).toBe(false);
	});

	it("rounds the credits to one decimal", () => {
		const w = render({ connected: true, credits_used: 12.3456 });
		expect(w.get('[data-test="flow-usage"]').text()).toContain("Flow used 12.3 credits this month");
	});

	it("adds the paused copy when credits ran out", () => {
		const w = render({ connected: true, credits_used: 3200, paused: true });
		expect(w.get('[data-test="flow-paused"]').text()).toBe(
			"Out of credits: Flow and FAC Chat are paused until you buy credits or your credits renew."
		);
	});
});
