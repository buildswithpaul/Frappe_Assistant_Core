import { describe, it, expect } from "vitest";
import { autoApprovedPlan } from "./autoPlan";

// What AR's propose_build_plan returns in auto-approve mode (assistant_runtime/agent/build_plan.py).
const PLAN = {
	plan_id: "p1",
	summary: "A downtime tracker",
	changes: [{ doctype: "FAC Page", action: "create", name: "downtime", goes_live: false }],
};
const text = JSON.stringify({ auto_approved_plan: PLAN, message: "Carry out the listed changes" });
const block = (result, extra = {}) => ({ type: "tool_call", id: "t1", tool_name: "propose_build_plan", result, ...extra });

describe("autoApprovedPlan", () => {
	it("reads the plan from the result as AR streams and FAC stores it", () => {
		// Strands tool results are a content list of text blocks; the relay stores them unchanged.
		expect(autoApprovedPlan(block([{ text }]))).toEqual({ summary: PLAN.summary, changes: PLAN.changes });
	});

	it("reads a plain string or an object result too", () => {
		expect(autoApprovedPlan(block(text)).summary).toBe(PLAN.summary);
		expect(autoApprovedPlan(block({ auto_approved_plan: PLAN })).changes).toEqual(PLAN.changes);
	});

	it("is null for a plan the user was asked about, another tool or an unreadable result", () => {
		expect(autoApprovedPlan(block([{ text: "The user approved the plan." }]))).toBeNull();
		expect(autoApprovedPlan(block([{ text }], { tool_name: "create_document" }))).toBeNull();
		expect(autoApprovedPlan(block({ _truncated: true, preview: text.slice(0, 20) }))).toBeNull();
		expect(autoApprovedPlan(block(null))).toBeNull();
		expect(autoApprovedPlan(block([{ text: JSON.stringify({ auto_approved_plan: { changes: "x" } }) }]))).toBeNull();
	});
});
