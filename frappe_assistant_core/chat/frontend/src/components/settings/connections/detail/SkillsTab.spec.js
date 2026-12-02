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
import { useToast } from "@/composables/useToast";
import SkillsTab from "./SkillsTab.vue";

const CONNECTION = { server_name: "GitHub", status: "Active" };
// list_skills entries: AR assistant_runtime/api/users/mcp_servers.py:699-706
// ({ skill_id, uri, name, description, blocked }).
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

	const switchesOf = (w) => w.findAll('[data-test="skill-switch"]');
	const unblocked = [SKILLS[0], { ...SKILLS[1], blocked: false }];
	const noteOf = (w) => w.find('[data-test="save-note"]').text();

	it("renders no Save button", async () => {
		const w = await mountTab();
		expect(w.find('[data-test="save"]').exists()).toBe(false);
	});

	it("saves at once on flipping a skill: the full blocked list by URI, then Saved", async () => {
		api.connections.listSkills.mockResolvedValue({ supported: true, skills: unblocked });
		const w = await mountTab();
		await switchesOf(w)[0].setValue(false);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", ["x://s/triage"]);
		expect(noteOf(w)).toBe("Saved");
		expect(switchesOf(w)[0].element.checked).toBe(false);
		expect(w.emitted("saved")).toHaveLength(1);
	});

	it("keeps skills already blocked in the saved list", async () => {
		const w = await mountTab();
		await switchesOf(w)[0].setValue(false);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", [
			"x://s/release",
			"x://s/triage",
		]);
	});

	it("keeps a blocked URI the skill list no longer carries", async () => {
		const w = await mountTab();
		// Release is blocked, then the server stops offering it: AR's list_skills only
		// returns offered skills (mcp_servers.py:696-707), though the block is still stored.
		api.connections.listSkills.mockResolvedValue({ supported: true, skills: [SKILLS[0]] });
		await w.setProps({ connection: { ...CONNECTION, status: "Reconnected" } });
		await flushPromises();
		expect(switchesOf(w)).toHaveLength(1);
		await switchesOf(w)[0].setValue(false);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", [
			"x://s/release",
			"x://s/triage",
		]);
	});

	it("keeps a stored block on first load from the blocked_uris AR reports", async () => {
		// AR list_skills returns the stored list beside the offered skills
		// (assistant_runtime/api/users/mcp_servers.py, `blocked_uris`), including a
		// URI the server no longer offers.
		api.connections.listSkills.mockResolvedValue({
			supported: true,
			skills: [SKILLS[0]],
			blocked_uris: ["x://s/gone"],
		});
		const w = await mountTab();
		await switchesOf(w)[0].setValue(false);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", [
			"x://s/gone",
			"x://s/triage",
		]);
	});

	it("shows All on as on only when every skill is on, like the Tools group switch", async () => {
		const checked = async (skills) => {
			api.connections.listSkills.mockResolvedValue({ supported: true, skills });
			return (await mountTab()).find('[data-test="all-switch"]').element.checked;
		};
		expect(await checked(unblocked)).toBe(true);
		expect(await checked(SKILLS)).toBe(false);
		expect(await checked(SKILLS.map((s) => ({ ...s, blocked: true })))).toBe(false);
	});

	it("shows the stored state while a save is in flight", async () => {
		api.connections.setSkillVisibility.mockReturnValue(new Promise(() => {}));
		const w = await mountTab();
		await switchesOf(w)[0].setValue(false);
		expect(switchesOf(w)[0].element.checked).toBe(true);
	});

	it("All on off blocks every listed skill in one call", async () => {
		api.connections.listSkills.mockResolvedValue({ supported: true, skills: unblocked });
		const w = await mountTab();
		await w.find('[data-test="all-switch"]').setValue(false);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledTimes(1);
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", [
			"x://s/triage",
			"x://s/release",
		]);
	});

	it("All on on unblocks every listed skill in one call", async () => {
		const w = await mountTab();
		await w.find('[data-test="all-switch"]').setValue(true);
		await flushPromises();
		expect(api.connections.setSkillVisibility).toHaveBeenCalledTimes(1);
		expect(api.connections.setSkillVisibility).toHaveBeenCalledWith("GitHub", []);
	});

	it("disables every switch while a save is in flight", async () => {
		let finish;
		api.connections.setSkillVisibility.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const w = await mountTab();
		await switchesOf(w)[0].setValue(false);
		expect(switchesOf(w)[0].element.disabled).toBe(true);
		expect(w.find('[data-test="all-switch"]').element.disabled).toBe(true);
		finish({ success: true });
		await flushPromises();
		expect(switchesOf(w)[0].element.disabled).toBe(false);
	});

	it("clears Saved after about three seconds", async () => {
		vi.useFakeTimers();
		try {
			const w = await mountTab();
			await switchesOf(w)[0].setValue(false);
			await vi.advanceTimersByTimeAsync(0);
			expect(noteOf(w)).toBe("Saved");
			await vi.advanceTimersByTimeAsync(2900);
			expect(noteOf(w)).toBe("Saved");
			await vi.advanceTimersByTimeAsync(200);
			expect(noteOf(w)).toBe("");
		} finally {
			vi.useRealTimers();
		}
	});

	it("on failure shows the error and reverts to what the server holds", async () => {
		useToast().toasts.value = [];
		api.connections.setSkillVisibility.mockRejectedValue(new Error("AR said no"));
		const w = await mountTab();
		// The server's real state after the failure differs from both screens: the
		// write half-landed and Release is now unblocked while Triage is blocked.
		let resolveReload;
		api.connections.listSkills.mockReturnValue(new Promise((resolve) => (resolveReload = resolve)));
		await switchesOf(w)[0].setValue(false);
		await flushPromises();
		// The re-read is still pending: the list stays rendered, no loading flash.
		expect(w.find('[data-test="loading"]').exists()).toBe(false);
		expect(switchesOf(w)).toHaveLength(2);
		resolveReload({
			supported: true,
			skills: [{ ...SKILLS[0], blocked: true }, { ...SKILLS[1], blocked: false }],
		});
		await flushPromises();
		expect(useToast().toasts.value.map((t) => t.message)).toContain("AR said no");
		expect(noteOf(w)).toBe("");
		expect(switchesOf(w).map((s) => s.element.checked)).toEqual([false, true]);
	});

	it("emits unsupported and renders nothing when AR cannot serve skills", async () => {
		api.connections.listSkills.mockResolvedValue({ supported: false });
		const w = await mountTab();
		expect(w.emitted("unsupported")).toHaveLength(1);
		expect(w.find('[data-test="skills-tab"]').exists()).toBe(false);
	});

	it("offers Sign in again, not an error, on an expired connection, without listing", async () => {
		// AR marks the row Token Expired after a failed refresh; a probe cannot succeed.
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
		expect(w.find('[data-test="reauth-prompt"] p').text()).toBe("GitHub's access has expired. Sign in again to see its skills.");
		expect(w.find('[data-test="reauth-reconnect"]').text()).toBe("Sign in again");
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(api.connections.listSkills).not.toHaveBeenCalled();
		expect(w.emitted("reconnect")[0]).toEqual(["GitHub"]);
	});

	it("shows an error when loading fails on a healthy connection", async () => {
		api.connections.listSkills.mockRejectedValue(new Error("boom"));
		const w = await mountTab();
		expect(w.find('[data-test="error"]').text()).toBe("boom");
	});
});
