import { describe, expect, it } from "vitest";
import { buttonTooltipShim } from "../../build/buttonTooltipPlugin.js";
import { TooltipProvider, TooltipRoot, TooltipTrigger, injectTooltipProviderContext } from "../../build/buttonTooltipShim.js";
import { mount } from "@vue/test-utils";

const BUTTON = "/x/node_modules/frappe-ui/src/components/Button/Button.vue";
const resolveId = buttonTooltipShim().resolveId;

describe("buttonTooltipShim", () => {
	it("redirects reka-ui and the tooltip bubble for Button only", () => {
		expect(resolveId("reka-ui", BUTTON)).toMatch(/buttonTooltipShim\.js$/);
		expect(resolveId("../Tooltip/TooltipBubble.vue", BUTTON)).toMatch(/buttonTooltipShim\.js$/);
		// What the Vue plugin passes as the importer of Button's script block.
		expect(resolveId("reka-ui", `${BUTTON}?vue&type=script&lang.ts`)).toMatch(/buttonTooltipShim\.js$/);
	});

	it("leaves every other importer and specifier alone", () => {
		const other = "/x/node_modules/frappe-ui/src/components/Dialog/Dialog.vue";
		expect(resolveId("reka-ui", other)).toBeNull();
		expect(resolveId("reka-ui", "/x/src/components/Foo.vue")).toBeNull();
		expect(resolveId("reka-ui", undefined)).toBeNull();
		expect(resolveId("vue-router", BUTTON)).toBeNull();
	});

	it("throws a clear error when a stand-in renders, and has no provider context", () => {
		expect(injectTooltipProviderContext()).toBeNull();
		for (const c of [TooltipProvider, TooltipRoot, TooltipTrigger]) {
			expect(() => mount(c)).toThrow("tooltip prop is not supported on frappe-ui Button in FAC Chat or the Desk widget");
		}
	});
});
