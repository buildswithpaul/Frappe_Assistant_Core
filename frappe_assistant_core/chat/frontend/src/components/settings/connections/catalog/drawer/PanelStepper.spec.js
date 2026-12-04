import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PanelStepper from "./PanelStepper.vue";

const steps = [
	{ key: "choose", label: "Choose" },
	{ key: "signin", label: "Sign in" },
	{ key: "review", label: "Review" },
];

const mountStepper = (current) => mount(PanelStepper, { props: { steps, current } });
const item = (w, key) => w.find(`[data-step="${key}"]`);

describe("PanelStepper", () => {
	it("steps before the current one are marked done", () => {
		const w = mountStepper("review");
		expect(item(w, "choose").attributes("data-state")).toBe("done");
		expect(item(w, "signin").attributes("data-state")).toBe("done");
		expect(item(w, "review").attributes("data-state")).toBe("current");
	});

	it("steps after the current one are still ahead", () => {
		const w = mountStepper("choose");
		expect(item(w, "choose").attributes("data-state")).toBe("current");
		expect(item(w, "signin").attributes("data-state")).toBe("upcoming");
		expect(item(w, "review").attributes("data-state")).toBe("upcoming");
	});

	it("marks only the current step with aria-current", () => {
		const w = mountStepper("signin");
		expect(item(w, "signin").attributes("aria-current")).toBe("step");
		expect(item(w, "choose").attributes("aria-current")).toBeUndefined();
		expect(item(w, "review").attributes("aria-current")).toBeUndefined();
	});

	it("shows a number for open steps and a check for done ones, labelled for a screen reader", () => {
		const w = mountStepper("signin");
		expect(item(w, "signin").find(".panel-stepper__dot").text()).toBe("2");
		expect(item(w, "choose").find(".panel-stepper__dot svg").exists()).toBe(true);
		expect(item(w, "choose").text()).toContain("Choose");
		expect(item(w, "choose").text()).toContain("Done");
	});

	it("a current key the steps do not list marks every step done", () => {
		// The Done step of the panel is past the last stepper entry.
		const w = mountStepper("added");
		expect(w.findAll('[data-state="done"]')).toHaveLength(3);
		expect(w.find("[aria-current]").exists()).toBe(false);
	});
});
