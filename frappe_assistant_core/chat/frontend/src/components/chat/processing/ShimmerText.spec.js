import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import { afterEach, describe, expect, it, vi } from "vitest";
import ShimmerText from "./ShimmerText.vue";
import { usePreferences } from "@/composables/usePreferences";

const shimmer = (component, props) => mount(component, { props, slots: { default: "x" } });

afterEach(() => {
	usePreferences().preferences.reduceMotion = false;
	document.documentElement.classList.remove("reduce-motion");
	localStorage.clear();
	vi.resetModules();
});

describe("ShimmerText", () => {
	it("moves only while active", () => {
		expect(shimmer(ShimmerText).classes()).toEqual(["shimmer-text", "is-active"]);
		expect(shimmer(ShimmerText, { active: false }).classes()).toEqual(["shimmer-text"]);
	});

	// Settings > Appearance > Reduce motion writes this same object.
	it("stays still once the person turns motion off in Settings", async () => {
		const wrapper = shimmer(ShimmerText);

		usePreferences().preferences.reduceMotion = true;
		await nextTick();

		expect(wrapper.classes()).toEqual(["shimmer-text"]);
	});

	// The Desk widget mounts this too, where <html> is Desk's own page.
	it("reads the saved setting without touching the page", async () => {
		localStorage.setItem("faco-preferences", JSON.stringify({ reduceMotion: true }));
		vi.resetModules();
		const { default: FreshShimmerText } = await import("./ShimmerText.vue");

		expect(shimmer(FreshShimmerText).classes()).toEqual(["shimmer-text"]);
		expect(document.documentElement.classList.contains("reduce-motion")).toBe(false);

		// The app still applies it to its own page afterwards.
		(await import("@/composables/usePreferences")).usePreferences();
		expect(document.documentElement.classList.contains("reduce-motion")).toBe(true);
	});
});
