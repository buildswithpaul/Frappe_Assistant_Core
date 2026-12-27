import { beforeEach, describe, expect, it, vi } from "vitest";

const getCall = vi.fn();
vi.mock("../_core", () => ({ getCall: (...args) => getCall(...args) }));

import { analytics } from "./analytics";

// The names are the Python signatures': a misnamed date falls back to the last 30 days, silently.
describe("analytics", () => {
	beforeEach(() => getCall.mockReset().mockResolvedValue({}));

	it("asks for the conversations of a window", async () => {
		await analytics.getConversations("2026-12-14", "2026-12-27", { offset: 50 });
		expect(getCall).toHaveBeenCalledWith("frappe_assistant_core.chat.api.get_conversation_analytics", {
			start_date: "2026-12-14",
			end_date: "2026-12-27",
			user: null,
			limit: 50,
			offset: 50,
		});
	});

	it("narrows them to one person", async () => {
		await analytics.getConversations("2026-12-14", "2026-12-27", { user: "asha@example.com", limit: 3 });
		expect(getCall).toHaveBeenCalledWith("frappe_assistant_core.chat.api.get_conversation_analytics", {
			start_date: "2026-12-14",
			end_date: "2026-12-27",
			user: "asha@example.com",
			limit: 3,
			offset: 0,
		});
	});

	it("asks for Flow's runs in a window", async () => {
		await analytics.getFlowRuns("2026-12-14", "2026-12-27");
		expect(getCall).toHaveBeenCalledWith("frappe_assistant_core.flow.fac_cloud.get_flow_runs", {
			start_date: "2026-12-14",
			end_date: "2026-12-27",
		});
	});
});
