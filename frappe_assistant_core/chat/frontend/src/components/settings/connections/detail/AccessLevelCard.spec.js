import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import AccessLevelCard from "./AccessLevelCard.vue";

const mountCard = (props = {}) => mount(AccessLevelCard, { props: { level: "ask", ...props } });

describe("AccessLevelCard", () => {
	it("shows each level with its sub-line, verbatim", () => {
		const text = mountCard().text();
		[
			"Read only",
			"Look things up, never change anything",
			"Read, and ask before changes",
			"You approve every change in chat",
			"Full access",
			"Changes run without asking",
		].forEach((copy) => expect(text).toContain(copy));
	});

	it("marks only the ask level Recommended", () => {
		const w = mountCard({ level: "full" });
		expect(w.findAll('[data-test="recommended"]')).toHaveLength(1);
		expect(w.find('[data-test="level-ask"] [data-test="recommended"]').exists()).toBe(true);
	});

	it("checks the level it is given and no other", () => {
		const w = mountCard({ level: "read_only" });
		const checked = w.findAll('[role="radio"]').filter((r) => r.attributes("aria-checked") === "true");
		expect(checked.map((r) => r.attributes("data-test"))).toEqual(["level-read_only"]);
	});

	it("emits the chosen level without checking it itself", async () => {
		const w = mountCard({ level: "ask" });
		await w.find('[data-test="level-full"]').trigger("click");
		expect(w.emitted("choose")).toEqual([["full"]]);
		expect(w.find('[data-test="level-full"]').attributes("aria-checked")).toBe("false");
	});

	it("notes the exceptions on the checked level", () => {
		expect(mountCard({ exceptionCount: 2 }).find('[data-test="level-exceptions"]').text()).toBe(
			"2 exceptions"
		);
		expect(mountCard().find('[data-test="level-exceptions"]').exists()).toBe(false);
	});

	it("moves focus between the levels with the arrow keys, without choosing", async () => {
		const w = mount(AccessLevelCard, { props: { level: "ask" }, attachTo: document.body });
		const option = (value) => w.find(`[data-test="level-${value}"]`);
		// One tab stop: the checked level.
		expect(option("ask").attributes("tabindex")).toBe("0");
		expect(option("full").attributes("tabindex")).toBe("-1");
		option("ask").element.focus();
		await option("ask").trigger("keydown", { key: "ArrowDown" });
		expect(document.activeElement).toBe(option("full").element);
		await option("full").trigger("keydown", { key: "ArrowRight" });
		expect(document.activeElement).toBe(option("read_only").element);
		await option("read_only").trigger("keydown", { key: "ArrowUp" });
		expect(document.activeElement).toBe(option("full").element);
		await option("full").trigger("keydown", { key: "ArrowLeft" });
		expect(document.activeElement).toBe(option("ask").element);
		expect(w.emitted("choose")).toBeUndefined();
		w.unmount();
	});
});
