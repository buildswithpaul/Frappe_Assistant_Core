import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ContextRail from "../ContextRail.vue";
import { deriveArtifacts } from "@/utils/contextArtifacts";

const STARTED = "2026-07-20T09:00:00.000Z";
const call = (id, tool_name, input = {}) => ({
	type: "tool_call",
	id,
	tool_name,
	input,
	status: "running",
	startTime: STARTED,
});
const card = (id, tool_name, status = "pending") => ({
	type: "interaction",
	id,
	interactionType: "approval",
	tool_name,
	input: {},
	status,
});

const GATED = call("a", "send_email");
const READ = call("b", "list_documents", { doctype: "Item" });

// What ChatView hands the rail: `live` while the turn streams, `paused` while it waits at a card.
const turn = (blocks, { streaming = false, paused = false } = {}) => ({
	artifacts: deriveArtifacts(blocks, { live: streaming || paused }),
	live: streaming,
	paused,
});
const mountRail = (blocks, state) => mount(ContextRail, { props: turn(blocks, state) });
const rows = (wrapper) => wrapper.findAll(".tl-row");

beforeEach(() => {
	setActivePinia(createPinia());
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2026-07-20T09:00:05.000Z"));
});
afterEach(() => vi.useRealTimers());

function expectWaiting(row) {
	expect(row.classes()).toContain("is-waiting");
	expect(row.classes()).not.toContain("is-running");
	expect(row.find(".tl-duration").text()).toBe("");
	expect(row.find(".tl-node").attributes("aria-hidden")).toBeUndefined();
	const chip = row.find(".tl-node .status-chip");
	expect(chip.classes()).toContain("chip-waiting");
	expect(chip.attributes("aria-label")).toBe("Waiting");
}

describe("ContextRail step held at a card", () => {
	// The call arrives as `running` and its card lands after it, mid-stream or once paused.
	it.each([
		["paused", { paused: true }],
		["still streaming", { streaming: true }],
	])("stays listed and still while the turn is %s", async (_, state) => {
		const wrapper = mountRail([GATED], { streaming: true });

		await wrapper.setProps(turn([GATED, card("a", "send_email")], state));
		await vi.advanceTimersByTimeAsync(3000);

		expect(wrapper.find(".tl-summary").exists()).toBe(false);
		expectWaiting(rows(wrapper)[0]);
	});

	it("times only the parallel call that needs no approval", async () => {
		const wrapper = mountRail([READ, GATED, card("a", "send_email")], { streaming: true });

		await vi.advanceTimersByTimeAsync(2000);
		const [read, gated] = rows(wrapper);

		expect(read.classes()).toContain("is-running");
		expect(read.find(".tl-duration").text()).toBe("7.0s…");
		expectWaiting(gated);
	});

	it("runs again once the person approves", async () => {
		const wrapper = mountRail([GATED, card("a", "send_email")], { paused: true });

		// Approving resolves the card (resolveInteraction) and the resume streams into the same turn.
		await wrapper.setProps(turn([GATED, card("a", "send_email", "approved")], { streaming: true }));
		const [row] = rows(wrapper);

		expect(row.classes()).toContain("is-running");
		expect(row.find(".status-chip").exists()).toBe(false);
		expect(row.find(".tl-node").attributes("aria-hidden")).toBe("true");
		expect(row.find(".tl-duration").text()).toBe("5.0s…");
	});
});
