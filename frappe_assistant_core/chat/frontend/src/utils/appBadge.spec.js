import { describe, it, expect, vi } from "vitest";
import { showApprovalBadge } from "./appBadge";

describe("showApprovalBadge", () => {
	it("marks the icon while an approval waits", () => {
		const nav = { setAppBadge: vi.fn(() => Promise.resolve()), clearAppBadge: vi.fn() };
		showApprovalBadge(true, nav);
		// No count: a bare dot, since only the open conversation is known.
		expect(nav.setAppBadge).toHaveBeenCalledWith();
		expect(nav.clearAppBadge).not.toHaveBeenCalled();
	});

	it("clears the icon once nothing waits", () => {
		const nav = { setAppBadge: vi.fn(), clearAppBadge: vi.fn(() => Promise.resolve()) };
		showApprovalBadge(false, nav);
		expect(nav.clearAppBadge).toHaveBeenCalled();
	});

	it("is a no-op where the browser has no badge", () => {
		expect(() => showApprovalBadge(true, {})).not.toThrow();
	});

	it("swallows a refusal, sync or async", async () => {
		const rejecting = { setAppBadge: vi.fn(() => Promise.reject(new Error("NotAllowedError"))) };
		const throwing = {
			setAppBadge: () => {
				throw new Error("SecurityError");
			},
		};
		expect(() => showApprovalBadge(true, rejecting)).not.toThrow();
		expect(() => showApprovalBadge(true, throwing)).not.toThrow();
		await Promise.resolve();
	});
});
