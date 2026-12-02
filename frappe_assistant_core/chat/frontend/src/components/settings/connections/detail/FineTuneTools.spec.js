import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import FineTuneTools from "./FineTuneTools.vue";

// Tool rows as useToolSettings maps AR's tool_details
// (assistant_runtime/api/users/mcp_servers.py:806-809); state as deriveAccess returns it.
const TOOLS = [
	{ name: "search", description: "Find documents", read_only: true, background: false },
	{ name: "send", description: "Send a message", read_only: false, background: true },
	{ name: "post", description: "Post an update", read_only: false, background: false },
];
const STATE = {
	search: { kind: "read", on: true, asks: false },
	send: { kind: "change", on: true, asks: true },
	post: { kind: "change", on: true, asks: false },
};

const mountList = (props = {}) =>
	mount(FineTuneTools, { props: { tools: TOOLS, state: STATE, exceptions: [], ...props } });

const open = async (w) => {
	await w.find('[data-test="fine-tune-toggle"]').trigger("click");
	return w;
};

// Rows show readable names, so find them by the raw name each one carries in its title.
const row = (w, name) =>
	w.findAll('[data-test="tool-row"]').find((r) => r.find('[data-test="tool-name"]').attributes("title") === name);

describe("FineTuneTools", () => {
	it("starts collapsed and summarises the exceptions", () => {
		const w = mountList({ exceptions: ["post", "search"] });
		expect(w.text()).toContain("Fine-tune individual tools");
		expect(w.find('[data-test="fine-tune-summary"]').text()).toBe("2 exceptions");
		expect(w.find('[data-test="fine-tune-body"]').exists()).toBe(false);
		expect(mountList().find('[data-test="fine-tune-summary"]').text()).toBe("No exceptions");
	});

	it("groups the tools with their counts", async () => {
		const w = await open(mountList());
		expect(w.find('[data-test="group-read"]').text()).toBe("Looks things up · 1");
		expect(w.find('[data-test="group-change"]').text()).toBe("Makes changes · 2");
	});

	it("says whether each change tool asks, and badges background tools", async () => {
		const w = await open(mountList());
		expect(row(w, "send").find('[data-test="asks-chip"]').text()).toBe("Asks");
		expect(row(w, "post").find('[data-test="asks-chip"]').text()).toBe("Doesn't ask");
		expect(row(w, "search").find('[data-test="asks-chip"]').exists()).toBe(false);
		expect(row(w, "send").find('[data-test="background-badge"]').text()).toBe("Runs in background");
		expect(row(w, "post").find('[data-test="background-badge"]').exists()).toBe(false);
	});

	it("shows the chip on a read tool only while it asks, and offers to stop", async () => {
		const state = { ...STATE, search: { kind: "read", on: true, asks: true } };
		const w = await open(mountList({ state }));
		await row(w, "search").find('[data-test="asks-chip"]').trigger("click");
		expect(w.emitted("set-asks")).toEqual([["search", false]]);
	});

	it("offers a filter only past 12 tools", async () => {
		expect((await open(mountList())).find('[data-test="filter"]').exists()).toBe(false);
		const many = Array.from({ length: 13 }, (_, i) => ({
			name: `tool_${i}`,
			description: "",
			read_only: true,
			background: false,
		}));
		const state = Object.fromEntries(many.map((t) => [t.name, { kind: "read", on: true, asks: false }]));
		const w = await open(mountList({ tools: many, state }));
		await w.find('[data-test="filter"]').setValue("tool_12");
		expect(w.findAll('[data-test="tool-row"]')).toHaveLength(1);
	});

	describe("the filter", () => {
		const filler = Array.from({ length: 12 }, (_, i) => ({
			name: `tool_${i}`,
			description: "",
			read_only: true,
			background: false,
		}));
		const calendar = { name: "list_calendar_events", description: null, read_only: true, background: false };
		const many = [...filler, calendar];
		const state = Object.fromEntries(many.map((t) => [t.name, { kind: "read", on: true, asks: false }]));
		const filtered = async (text) => {
			const w = await open(mountList({ tools: many, state }));
			await w.find('[data-test="filter"]').setValue(text);
			return w;
		};

		it("matches the readable name a row shows, not only the raw one", async () => {
			const w = await filtered("calendar events");
			expect(w.findAll('[data-test="tool-row"]')).toHaveLength(1);
			expect(w.find('[data-test="tool-name"]').text()).toBe("List calendar events");
		});

		it("copes with a tool whose description is null", async () => {
			const w = await filtered("zzz");
			expect(w.findAll('[data-test="tool-row"]')).toHaveLength(0);
			expect(w.text()).toContain("No tool matches");
		});
	});

	it("emits a switch change and keeps showing the stored state", async () => {
		const w = await open(mountList());
		const input = row(w, "post").find('[data-test="tool-switch"]');
		input.element.checked = false;
		await input.trigger("change");
		expect(w.emitted("toggle")).toEqual([["post", false]]);
		expect(input.element.checked).toBe(true);
	});

	it("emits a group switch by kind", async () => {
		const w = await open(mountList());
		const input = w.find('[data-test="group-switch-change"]');
		input.element.checked = false;
		await input.trigger("change");
		expect(w.emitted("toggle-group")).toEqual([["change", false]]);
	});

	it("hides the group switches while a filter narrows the rows", async () => {
		const many = Array.from({ length: 13 }, (_, i) => ({
			name: `tool_${i}`,
			description: "",
			read_only: false,
			background: false,
		}));
		const state = Object.fromEntries(many.map((t) => [t.name, { kind: "change", on: true, asks: true }]));
		const w = await open(mountList({ tools: many, state }));
		expect(w.find('[data-test="group-switch-change"]').exists()).toBe(true);
		await w.find('[data-test="filter"]').setValue("tool_1");
		expect(w.find('[data-test="group-switch-change"]').exists()).toBe(false);
		await w.find('[data-test="filter"]').setValue("  ");
		expect(w.find('[data-test="group-switch-change"]').exists()).toBe(true);
	});

	describe("readable tool rows", () => {
		const RAW = "apply_sensitive_thread_label";
		const readable = (description) => {
			const tools = [{ name: RAW, description, read_only: false, background: false }];
			const state = { [RAW]: { kind: "change", on: true, asks: false } };
			return open(mountList({ tools, state }));
		};

		it("shows a readable name, with the raw name in title and aria-label", async () => {
			const w = await readable("Apply a label.");
			const name = w.find('[data-test="tool-name"]');
			expect(name.text()).toBe("Apply sensitive thread label");
			expect(name.attributes("title")).toBe(RAW);
			expect(w.find('[data-test="tool-switch"]').attributes("aria-label")).toBe(
				`Use Apply sensitive thread label (${RAW})`
			);
		});

		it("shows the first plain sentence of the description", async () => {
			const w = await readable("Apply a `label` to a thread. Needs the thread id.");
			expect(w.find('[data-test="tool-description"]').text()).toBe("Apply a label to a thread.");
		});

		it("renders no description line when nothing is left of it", async () => {
			const w = await readable("``");
			expect(w.find('[data-test="tool-description"]').exists()).toBe(false);
		});

		it("filters on the raw name and the raw description", async () => {
			const many = Array.from({ length: 13 }, (_, i) => ({
				name: `tool_${i}`,
				description: i === 3 ? "Needs the `zebra` flag." : "",
				read_only: true,
				background: false,
			}));
			const state = Object.fromEntries(many.map((t) => [t.name, { kind: "read", on: true, asks: false }]));
			const w = await open(mountList({ tools: many, state }));
			await w.find('[data-test="filter"]').setValue("tool_7");
			expect(w.findAll('[data-test="tool-row"]')).toHaveLength(1);
			await w.find('[data-test="filter"]').setValue("`zebra`");
			expect(w.findAll('[data-test="tool-row"]')).toHaveLength(1);
		});
	});
});
