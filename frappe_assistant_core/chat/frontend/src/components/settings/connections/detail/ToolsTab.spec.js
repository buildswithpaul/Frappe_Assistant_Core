import { beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, onMounted, watch } from "vue";
import { createPinia, setActivePinia } from "pinia";

vi.mock("@/api/client", () => {
	const api = {
		connections: {
			list: vi.fn().mockResolvedValue({ connections: [] }),
			test: vi.fn(),
			setToolVisibility: vi.fn().mockResolvedValue({}),
		},
		tools: {
			listPreferences: vi.fn().mockResolvedValue({ preferences: {} }),
			setPreference: vi.fn().mockResolvedValue({}),
		},
	};
	return { api, default: api };
});

import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import AccessLevelPanel from "./AccessLevelPanel.vue";
import ToolsTab from "./ToolsTab.vue";
import { useToolSettings } from "./useToolSettings";

// A list_connections row: AR assistant_runtime/api/users/mcp_servers.py:357 parses
// `blocked_tools` into a list; `managed` and `slug` come with it.
const CONNECTION = { server_name: "Acme", slug: "acme", status: "Active", blocked_tools: [] };
const MANAGED = { server_name: "Main Frappe Site", slug: "", managed: true, status: "Active", blocked_tools: [] };

// test_connection result: AR assistant_runtime/api/users/mcp_servers.py:806-809.
const probe = (tool_details) => ({
	success: true,
	tool_count: tool_details.length,
	tools: tool_details.map((t) => t.name),
	tool_details,
});

const MIXED = [
	{ name: "search", description: "Find documents", read_only: true },
	{ name: "send", description: "Send a message", read_only: false },
	{ name: "post", description: "Post an update", read_only: false },
];
// Stands in for the page's one confirmation dialog (ConfirmDialog.vue); a panel that imported
// another confirm component would show up as the real one and find no stub.
vi.mock("../ConfirmDialog.vue", () => ({
	default: {
		name: "ConfirmDialog",
		props: ["open", "title"],
		emits: ["confirm", "cancel"],
		template: `<div v-if="open" data-test="confirm"><h3>{{ title }}</h3>
			<button data-test="confirm-ok" @click="$emit('confirm')" />
			<button data-test="confirm-cancel" @click="$emit('cancel')" /></div>`,
	},
}));

// The page's arrangement in miniature: one useToolSettings instance read by both the tab and the
// access-level panel (ConnectionDetail does the same and re-reads on a status change).
const Host = defineComponent({
	props: { connection: { type: Object, required: true } },
	emits: ["saved", "reconnect"],
	setup(props, { emit }) {
		const settings = useToolSettings(() => props.connection, { onSaved: () => emit("saved") });
		onMounted(settings.refresh);
		watch(() => props.connection.status, settings.refresh);
		return () => [
			h(AccessLevelPanel, { settings }),
			h(ToolsTab, { connection: props.connection, settings, onReconnect: (name) => emit("reconnect", name) }),
		];
	},
});

const mountTab = async (connection = CONNECTION) => {
	const w = mount(Host, { props: { connection } });
	await flushPromises();
	return w;
};

const checkedLevel = (w) =>
	w.findAll('[role="radio"]').find((r) => r.attributes("aria-checked") === "true")?.attributes("data-test");

const expand = async (w) => {
	await w.find('[data-test="fine-tune-toggle"]').trigger("click");
};

// Rows show readable names; the raw name each carries is in its title.
const row = (w, name) =>
	w.findAll('[data-test="tool-row"]').find((r) => r.find('[data-test="tool-name"]').attributes("title") === name);

const flip = async (input, checked) => {
	input.element.checked = checked;
	await input.trigger("change");
	await flushPromises();
};

describe("ToolsTab", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		vi.clearAllMocks();
		api.connections.list.mockResolvedValue({ connections: [] });
		api.connections.setToolVisibility.mockResolvedValue({});
		api.tools.listPreferences.mockResolvedValue({ preferences: {} });
		api.tools.setPreference.mockResolvedValue({});
		useToast().toasts.value = [];
	});

	it("offers the three levels with Recommended on ask, checked at the derived level", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_send: "always_allow", acme_post: "always_allow" },
		});
		const w = await mountTab();
		const text = w.find('[data-test="access-card"]').text();
		["Read only", "Read, and ask before changes", "Full access"].forEach((label) =>
			expect(text).toContain(label)
		);
		expect(w.find('[data-test="level-ask"] [data-test="recommended"]').text()).toBe("Recommended");
		expect(checkedLevel(w)).toBe("level-full");
	});

	it("choosing Full writes visibility, then a preference per change tool, then says Saved", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		const order = [];
		api.connections.setToolVisibility.mockImplementation(async () => order.push("visibility"));
		api.tools.setPreference.mockImplementation(async (name) => order.push(name));
		const w = await mountTab();
		expect(checkedLevel(w)).toBe("level-ask");
		await w.find('[data-test="level-full"]').trigger("click");
		await flushPromises();
		expect(order).toEqual(["visibility", "acme_send", "acme_post"]);
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", []);
		expect(api.tools.setPreference).toHaveBeenCalledWith("acme_send", "always_allow");
		expect(w.find('[data-test="save-note"]').text()).toBe("Saved");
		expect(checkedLevel(w)).toBe("level-full");
		expect(w.emitted("saved")).toHaveLength(1);
	});

	it("asks before replacing exceptions, and Cancel writes nothing", async () => {
		const tools = [...MIXED, { name: "drop", read_only: false }, { name: "edit", read_only: false }];
		api.connections.test.mockResolvedValue(probe(tools));
		// send + post ask, drop + edit run freely: the tie goes to ask (Ruling U1), two exceptions.
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_send: "ask", acme_post: "ask", acme_drop: "always_allow", acme_edit: "always_allow" },
		});
		const w = await mountTab();
		expect(checkedLevel(w)).toBe("level-ask");
		await w.find('[data-test="level-read_only"]').trigger("click");
		expect(w.find('[data-test="confirm"]').text()).toContain("This replaces 2 custom settings");
		await w.find('[data-test="confirm-cancel"]').trigger("click");
		await flushPromises();
		expect(w.find('[data-test="confirm"]').exists()).toBe(false);
		expect(api.connections.setToolVisibility).not.toHaveBeenCalled();
		expect(api.tools.setPreference).not.toHaveBeenCalled();
		expect(checkedLevel(w)).toBe("level-ask");
	});

	it("counts only the exceptions a level would change", async () => {
		const tools = [...MIXED, { name: "drop", read_only: false }, { name: "edit", read_only: false }];
		api.connections.test.mockResolvedValue(probe(tools));
		// send + post ask, drop + edit already run freely (tie -> ask, Ruling U1); search asks too.
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_drop: "always_allow", acme_edit: "always_allow", acme_search: "ask" },
		});
		const w = await mountTab();
		expect(checkedLevel(w)).toBe("level-ask");
		// Full replaces nothing: drop and edit already hold it; search's "ask" is untouched.
		await w.find('[data-test="level-full"]').trigger("click");
		await flushPromises();
		expect(w.find('[data-test="confirm"]').exists()).toBe(false);
		expect(api.tools.setPreference.mock.calls).toEqual([
			["acme_send", "always_allow"],
			["acme_post", "always_allow"],
		]);
	});

	it("names the exceptions Read only would replace", async () => {
		const tools = [...MIXED, { name: "drop", read_only: false }, { name: "edit", read_only: false }];
		api.connections.test.mockResolvedValue(probe(tools));
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_drop: "always_allow", acme_edit: "always_allow", acme_search: "ask" },
		});
		const w = await mountTab();
		await w.find('[data-test="level-read_only"]').trigger("click");
		expect(w.find('[data-test="confirm"]').text()).toContain("This replaces 2 custom settings");
	});

	it("clears Saved after about three seconds", async () => {
		vi.useFakeTimers();
		try {
			api.connections.test.mockResolvedValue(probe(MIXED));
			const w = await mountTab();
			await w.find('[data-test="level-full"]').trigger("click");
			await flushPromises();
			expect(w.find('[data-test="save-note"]').text()).toBe("Saved");
			await vi.advanceTimersByTimeAsync(2900);
			expect(w.find('[data-test="save-note"]').text()).toBe("Saved");
			await vi.advanceTimersByTimeAsync(200);
			expect(w.find('[data-test="save-note"]').text()).toBe("");
		} finally {
			vi.useRealTimers();
		}
	});

	it("confirming the replacement writes the chosen level", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED.concat({ name: "drop", read_only: false })));
		api.tools.listPreferences.mockResolvedValue({ preferences: { acme_drop: "always_allow" } });
		const w = await mountTab();
		await w.find('[data-test="level-read_only"]').trigger("click");
		expect(w.find('[data-test="confirm"]').text()).toContain("This replaces 1 custom setting");
		await w.find('[data-test="confirm-ok"]').trigger("click");
		await flushPromises();
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", ["send", "post", "drop"]);
		expect(checkedLevel(w)).toBe("level-read_only");
	});

	it("a rejected preference write reloads the stored state and shows the error", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		api.tools.setPreference.mockRejectedValueOnce(new Error("AR said no"));
		// What AR really holds after the half-failed save: the visibility write landed
		// on a list another tab had already set to block both change tools.
		api.connections.list.mockResolvedValue({
			connections: [{ ...CONNECTION, blocked_tools: ["send", "post"] }],
		});
		const w = await mountTab();
		expect(checkedLevel(w)).toBe("level-ask");
		await w.find('[data-test="level-full"]').trigger("click");
		await flushPromises();
		expect(api.connections.list).toHaveBeenCalled();
		expect(api.tools.listPreferences).toHaveBeenCalledTimes(2);
		expect(useToast().toasts.value.map((t) => t.message)).toContain("AR said no");
		expect(checkedLevel(w)).toBe("level-read_only");
		expect(w.find('[data-test="save-note"]').text()).toBe("");
		expect(w.emitted("saved")).toBeUndefined();
	});

	it("keeps Fine-tune collapsed with its exception summary", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		let w = await mountTab();
		expect(w.find('[data-test="fine-tune-summary"]').text()).toBe("No exceptions");
		expect(w.find('[data-test="fine-tune-body"]').exists()).toBe(false);

		api.connections.test.mockResolvedValue(probe(MIXED.concat({ name: "drop", read_only: false })));
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_drop: "always_allow", acme_search: "ask" },
		});
		w = await mountTab();
		expect(w.find('[data-test="fine-tune-summary"]').text()).toBe("2 exceptions");
	});

	it("a single tool switch saves immediately", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		const w = await mountTab();
		await expand(w);
		await flip(row(w, "send").find('[data-test="tool-switch"]'), false);
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", ["send"]);
		expect(api.tools.setPreference).not.toHaveBeenCalled();
		expect(w.find('[data-test="save-note"]').text()).toBe("Saved");
		expect(row(w, "send").find('[data-test="tool-switch"]').element.checked).toBe(false);
	});

	it("turning on a tool stored as block also writes the level's value", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		api.tools.listPreferences.mockResolvedValue({ preferences: { acme_send: "block" } });
		const w = await mountTab();
		await expand(w);
		await flip(row(w, "send").find('[data-test="tool-switch"]'), true);
		// Not in the visibility list, so only the preference moves.
		expect(api.connections.setToolVisibility).not.toHaveBeenCalled();
		expect(api.tools.setPreference).toHaveBeenCalledWith("acme_send", "ask");
	});

	it("under Read only, a change tool switched on asks even with a stale always_allow", async () => {
		// Full, then Read only: levelWrites blocks change tools by visibility and keeps
		// their stored preference, so "always_allow" is still stored (accessLevel.js).
		api.connections.test.mockResolvedValue(probe(MIXED));
		api.tools.listPreferences.mockResolvedValue({
			preferences: { acme_send: "always_allow", acme_post: "always_allow" },
		});
		const w = await mountTab({ ...CONNECTION, blocked_tools: ["send", "post"] });
		expect(checkedLevel(w)).toBe("level-read_only");
		await expand(w);
		await flip(row(w, "post").find('[data-test="tool-switch"]'), true);
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", ["send"]);
		expect(api.tools.setPreference).toHaveBeenCalledWith("acme_post", "ask");
	});

	it("a failed switch save snaps the switch back to the stored state", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		api.connections.setToolVisibility.mockRejectedValueOnce(new Error("offline"));
		api.connections.list.mockResolvedValue({ connections: [CONNECTION] });
		const w = await mountTab();
		await expand(w);
		await flip(row(w, "send").find('[data-test="tool-switch"]'), false);
		expect(row(w, "send").find('[data-test="tool-switch"]').element.checked).toBe(true);
		expect(useToast().toasts.value.map((t) => t.message)).toContain("offline");
	});

	it("the Asks chip flips a change tool between ask and always_allow", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		const w = await mountTab();
		await expand(w);
		const chip = row(w, "send").find('[data-test="asks-chip"]');
		expect(chip.text()).toBe("Asks");
		await chip.trigger("click");
		await flushPromises();
		expect(api.tools.setPreference).toHaveBeenCalledWith("acme_send", "always_allow");
		expect(row(w, "send").find('[data-test="asks-chip"]').text()).toBe("Doesn't ask");
	});

	it("a group switch is one visibility write", async () => {
		api.connections.test.mockResolvedValue(probe(MIXED));
		const w = await mountTab();
		await expand(w);
		await flip(w.find('[data-test="group-switch-change"]'), false);
		expect(api.connections.setToolVisibility).toHaveBeenCalledTimes(1);
		expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Acme", ["send", "post"]);
		expect(checkedLevel(w)).toBe("level-read_only");
	});

	it("shows no level card when a connection has no change tools", async () => {
		api.connections.test.mockResolvedValue(probe([MIXED[0]]));
		const w = await mountTab();
		expect(w.find('[data-test="access-card"]').exists()).toBe(false);
		expect(w.find('[data-test="fine-tune-body"]').exists()).toBe(true);
	});

	describe("the managed connection", () => {
		it("has no level card, says how FACO asks, and writes nothing on open", async () => {
			// Smart approvals need these tools to have NO stored preference.
			api.connections.test.mockResolvedValue(probe(MIXED));
			const w = await mountTab(MANAGED);
			expect(w.find('[data-test="access-card"]').exists()).toBe(false);
			expect(w.find('[data-test="managed-line"]').text()).toBe(
				"FACO asks before changes it judges risky."
			);
			expect(w.findAll('[data-test="tool-row"]')).toHaveLength(3);
			expect(api.connections.setToolVisibility).not.toHaveBeenCalled();
			expect(api.tools.setPreference).not.toHaveBeenCalled();
		});

		it("switching a hidden change tool back on writes no preference", async () => {
			// Hidden from Fine-tune by visibility alone; a stored value would override
			// FACO's own judgement of risky changes (AR approval_hook.py managed steps).
			api.connections.test.mockResolvedValue(probe(MIXED));
			const w = await mountTab({ ...MANAGED, blocked_tools: ["post"] });
			await flip(row(w, "post").find('[data-test="tool-switch"]'), true);
			expect(api.connections.setToolVisibility).toHaveBeenCalledWith("Main Frappe Site", []);
			expect(api.tools.setPreference).not.toHaveBeenCalled();
		});

		it("summarises Fine-tune by tools off, not by exceptions to a level it never shows", async () => {
			api.connections.test.mockResolvedValue(probe(MIXED));
			// A stored "ask" on a read tool is an exception, but the tool is still on.
			api.tools.listPreferences.mockResolvedValue({ preferences: { search: "ask" } });
			let w = await mountTab(MANAGED);
			expect(w.find('[data-test="fine-tune-summary"]').text()).toBe("All on");

			w = await mountTab({ ...MANAGED, blocked_tools: ["post"] });
			expect(w.find('[data-test="fine-tune-summary"]').text()).toBe("1 off");
		});

		it("keys preferences by the bare name the model sees", async () => {
			api.connections.test.mockResolvedValue(probe(MIXED));
			const w = await mountTab(MANAGED);
			await row(w, "send").find('[data-test="asks-chip"]').trigger("click");
			await flushPromises();
			expect(api.tools.setPreference).toHaveBeenCalledWith("send", "always_allow");
		});
	});

	it("badges a background tool and says the server supports background tasks", async () => {
		api.connections.test.mockResolvedValue(
			probe([
				{ name: "sync", read_only: false, execution: { taskSupport: "optional" } },
				{ name: "now", read_only: false },
			])
		);
		const w = await mountTab();
		await expand(w);
		expect(w.findAll('[data-test="background-badge"]')).toHaveLength(1);
		expect(w.find('[data-test="background-badge"]').text()).toBe("Runs in background");
		expect(w.find('[data-test="background-hint"]').text()).toBe("Supports background tasks");
	});

	it("shows neither when no tool supports background tasks", async () => {
		api.connections.test.mockResolvedValue(probe([{ name: "now", read_only: false }]));
		const w = await mountTab();
		await expand(w);
		expect(w.text()).not.toContain("Runs in background");
		expect(w.text()).not.toContain("Supports background tasks");
	});

	it("offers Sign in again, not an error, when the probe says the access expired", async () => {
		// AR flips the row to Token Expired only after a probe fails to refresh, so
		// the row can still read Active when the tab mounts.
		api.connections.test.mockResolvedValue({ success: false, needs_reauth: true });
		const w = await mountTab();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
		expect(w.find('[data-test="reauth-prompt"] p').text()).toBe("Acme's access has expired. Sign in again to see its tools.");
		expect(w.find('[data-test="reauth-reconnect"]').text()).toBe("Sign in again");
		await w.find('[data-test="reauth-reconnect"]').trigger("click");
		expect(w.emitted("reconnect")[0]).toEqual(["Acme"]);
	});

	it("skips the probe when AR has already marked the connection expired", async () => {
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(api.connections.test).not.toHaveBeenCalled();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
	});

	it("re-probes when the status moves from Token Expired to Active", async () => {
		// The wizard closes before the store reload lands, so the tab first sees
		// the stale expired row and only later the refreshed Active one.
		api.connections.test.mockResolvedValue(probe([{ name: "now", read_only: false }]));
		const w = await mountTab({ ...CONNECTION, status: "Token Expired" });
		expect(api.connections.test).not.toHaveBeenCalled();
		await w.setProps({ connection: { ...CONNECTION, status: "Active" } });
		await flushPromises();
		expect(api.connections.test).toHaveBeenCalledTimes(1);
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(false);
		expect(w.find('[data-test="access-card"]').exists()).toBe(true);
	});

	it("keeps the reconnect prompt when refreshing the list fails", async () => {
		api.connections.test.mockResolvedValue({ success: false, needs_reauth: true });
		api.connections.list.mockRejectedValue(new Error("down"));
		const w = await mountTab();
		expect(w.find('[data-test="reauth-prompt"]').exists()).toBe(true);
		expect(w.find('[data-test="error"]').exists()).toBe(false);
	});

	it("shows a plain error for any other failed probe", async () => {
		api.connections.test.mockResolvedValue({ success: false, error: "boom" });
		const w = await mountTab();
		expect(w.find('[data-test="error"]').text()).toBe("boom");
	});
});
