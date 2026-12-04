import { describe, it, expect, vi } from "vitest";
import { hapticTap } from "./haptics";

const touch = { matchMedia: () => ({ matches: true }) };
const mouse = { matchMedia: () => ({ matches: false }) };

describe("hapticTap", () => {
	it("gives a short tick on a touch device", () => {
		const vibrate = vi.fn();
		hapticTap({ nav: { vibrate }, win: touch });
		expect(vibrate).toHaveBeenCalledWith(8);
	});

	it("stays still with a mouse", () => {
		const vibrate = vi.fn();
		hapticTap({ nav: { vibrate }, win: mouse });
		expect(vibrate).not.toHaveBeenCalled();
	});

	it("is a no-op where the browser has no vibration (iOS)", () => {
		expect(() => hapticTap({ nav: {}, win: touch })).not.toThrow();
	});

	it("swallows a browser that refuses to vibrate", () => {
		const vibrate = () => {
			throw new Error("blocked");
		};
		expect(() => hapticTap({ nav: { vibrate }, win: touch })).not.toThrow();
	});
});
