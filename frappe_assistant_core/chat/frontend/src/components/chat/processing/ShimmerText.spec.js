import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ShimmerText from "./ShimmerText.vue";

describe("ShimmerText", () => {
	it("moves only while active", () => {
		expect(mount(ShimmerText, { slots: { default: "x" } }).classes()).toEqual(["shimmer-text", "is-active"]);
		expect(mount(ShimmerText, { props: { active: false }, slots: { default: "x" } }).classes()).toEqual(["shimmer-text"]);
	});
});
