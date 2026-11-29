import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => ({
	api: {
		home: { get: vi.fn().mockResolvedValue({}), hideSignal: vi.fn(), saveDiscoveryState: vi.fn().mockResolvedValue({}) },
		workflows: { listRuns: vi.fn().mockResolvedValue({ runs: [] }), list: vi.fn().mockResolvedValue({ workflows: [] }) },
		billing: { getQuotaStatus: vi.fn().mockResolvedValue(null) },
		connections: {
			list: vi.fn().mockResolvedValue({
				connections: [{ server_name: "GitHub", enabled: true, status: "Active", managed: false }],
			}),
			listConnectors: vi.fn().mockResolvedValue({ supported: false, connectors: [] }),
		},
	},
}));

import WelcomeScreen from "../WelcomeScreen.vue";
import { useTemplateStore } from "@/stores/templateStore";

const template = { name: "GitHub:review-pr", original_name: "review-pr", server: "GitHub" };

describe("WelcomeScreen connect nudge", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		localStorage.clear();
		vi.stubGlobal("requestAnimationFrame", (cb) => {
			cb();
			return 1;
		});
	});

	it("relays the nudge's template once, for ChatView to run with useTemplate", async () => {
		// Production loads templates through loadTemplates(); the composer mounts it with the chat.
		useTemplateStore().templates = [template];
		const w = mount(WelcomeScreen, { slots: { composer: "<div />" } });
		await flushPromises();
		await w.get('[data-test="connect-nudge-action"]').trigger("click");
		expect(w.emitted("use-template")).toEqual([[template]]);
		expect(w.emitted("suggestion")).toBeUndefined();
	});
});
