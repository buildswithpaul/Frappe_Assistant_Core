import { describe, expect, it } from "vitest";
import { chipFor, flowState, modelsLine } from "./flowState";

describe("flowState", () => {
	it("is not connected on an unregistered site, whatever Flow holds", () => {
		expect(flowState({ using_fac_cloud: true }, false, null)).toBe("not_connected");
	});
	it("is on, or paused once the credits run out", () => {
		expect(flowState({ using_fac_cloud: true }, true, null)).toBe("on");
		expect(flowState({ using_fac_cloud: true }, true, { paused: true })).toBe("paused");
	});
	it("is ready, unless Flow uses another server", () => {
		expect(flowState({ using_fac_cloud: false }, true, null)).toBe("ready");
		expect(flowState({ other_server: true }, true, null)).toBe("other_server");
	});
	it("has a chip for every state", () => {
		for (const state of ["not_connected", "ready", "on", "paused", "other_server"]) {
			expect(chipFor(state).label).toBeTruthy();
		}
	});
});

describe("modelsLine", () => {
	it("names the models Flow shows", () => {
		expect(modelsLine({ chat: "Autopilot", helper: "Autopilot Lite" })).toContain("Autopilot Lite");
	});
	it("speaks of FAC Cloud's models before Flow has them", () => {
		expect(modelsLine(null)).toContain("FAC Cloud's models");
	});
});
