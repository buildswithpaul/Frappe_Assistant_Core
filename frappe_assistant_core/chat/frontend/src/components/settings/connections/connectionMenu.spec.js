import { describe, expect, it } from "vitest";
import { connectionMenuItems } from "./connectionMenu";

const keys = (opts) => connectionMenuItems(opts).map((i) => i.key);

describe("connectionMenuItems", () => {
	it("offers only Test on the managed row", () => {
		expect(keys({ managed: true, enabled: true, handEntered: true })).toEqual(["test"]);
	});

	it("orders toggle, edit, remove, test for a hand-entered row", () => {
		expect(keys({ managed: false, enabled: true, handEntered: true })).toEqual(["toggle", "edit", "remove", "test"]);
	});

	it("leaves Edit out of a wizard-built row", () => {
		expect(keys({ managed: false, enabled: true, handEntered: false })).toEqual(["toggle", "remove", "test"]);
	});

	it("labels the toggle by state and marks only Remove dangerous", () => {
		const on = connectionMenuItems({ managed: false, enabled: true, handEntered: false });
		const off = connectionMenuItems({ managed: false, enabled: false, handEntered: false });
		expect(on[0].label).toBe("Disable");
		expect(off[0].label).toBe("Enable");
		expect(on.filter((i) => i.danger).map((i) => i.key)).toEqual(["remove"]);
	});
});
