import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			listSkills: vi.fn(),
			setSkillVisibility: vi.fn().mockResolvedValue({ success: true }),
		},
	};
	return { api, default: api };
});

import api from "@/api/client";
import SkillsTab from "./SkillsTab.vue";

const CONNECTION = { server_name: "GitHub", status: "Active" };
const SKILLS = [
	{ skill_id: "triage", uri: "x://s/triage", name: "Triage", description: "Sort issues", blocked: false },
	{ skill_id: "release", uri: "x://s/release", name: "Release", description: "Ship it", blocked: true },
];

const mountTab = async (connection = CONNECTION) => {
	const w = mount(SkillsTab, { props: { connection } });
	await flushPromises();
	return w;
};

describe("SkillsTab", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		api.connections.listSkills.mockResolvedValue({ supported: true, skills: SKILLS });
	});

	it("lists skills with the switch on unless blocked, under the fixed intro", async () => {
		const w = await mountTab();
		expect(w.find('[data-test="intro"]').text()).toBe(
			"The assistant reads these before using GitHub's tools."
		);
		const rows = w.findAll('[data-test="skill-row"]');
		expect(rows).toHaveLength(2);
		expect(rows[0].text()).toContain("Triage");
		expect(rows[0].text()).toContain("Sort issues");
		const switches = w.findAll('[data-test="skill-switch"]');
		expect(switches[0].element.checked).toBe(true);
		expect(switches[1].element.checked).toBe(false);
	});

	it("saves the full blocked list by URI, not by name", async () => {
		api.connections.listSkills.mockResolvedValue({
			supported: true,
			skills: [SKILLS[0], { ...SKILLS[1], blocked: false }],
		});
		const w = await mountTab();
		await w.findAll('[data-test="skill-switch"]')[0].setValue(false);
		await w.find('[data-test="save"]').trigger("click");
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", ["x://s/triage"]);
		expect(w.emitted("saved")).toHaveLength(1);
	});

	it("keeps skills already blocked in the saved list", async () => {
		const w = await mountTab();
		await w.findAll('[data-test="skill-switch"]')[0].setValue(false);
		await w.find('[data-test="save"]').trigger("click");
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", [
			"x://s/release",
			"x://s/triage",
		]);
	});

	it("emits unsupported and renders nothing when AR cannot serve skills", async () => {
		api.connections.listSkills.mockResolvedValue({ supported: false });
		const w = await mountTab();
		expect(w.emitted("unsupported")).toHaveLength(1);
		expect(w.find('[data-test="skills-tab"]').exists()).toBe(false);
	});

	it("offers Reconnect, not an error, when loading fails on an expired connection", async () => {
		// AR marks the row Token Expired after a failed refresh, so listing fails on it.
		api.connections.listSkills.mockRejectedValue(new Error("401"));
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["GitHub"]);
	});

	it("shows an error when loading fails on a healthy connection", async () => {
		api.connections.listSkills.mockRejectedValue(new Error("boom"));
		const w = await mountTab();
		expect(w.find('[data-test="error"]').text()).toBe("boom");
	});
});
