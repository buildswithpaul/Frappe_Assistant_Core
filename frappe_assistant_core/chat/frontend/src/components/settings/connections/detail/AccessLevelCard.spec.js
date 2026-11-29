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
});
