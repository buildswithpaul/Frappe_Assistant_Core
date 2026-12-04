/**
 * Stands in, in the SPA and Desk widget builds, for the reka-ui tooltip parts frappe-ui's Button imports.
 * Button renders them only when given a `tooltip` prop, which no FAC Button passes; bundling the real
 * ones costs each build about 25 kB gzip, and in the SPA they load with the chat's first screen.
 * Rendering a stand-in throws so a future `tooltip` fails loudly.
 */
import { defineComponent } from "vue";

const MESSAGE = "tooltip prop is not supported on frappe-ui Button in FAC Chat or the Desk widget";

function unsupported(name) {
	return defineComponent({
		name,
		setup() {
			throw new Error(`${name}: ${MESSAGE}`);
		},
	});
}

export const TooltipProvider = unsupported("TooltipProvider");
export const TooltipRoot = unsupported("TooltipRoot");
export const TooltipTrigger = unsupported("TooltipTrigger");
export const injectTooltipProviderContext = () => null;
// The default export is what `import TooltipBubble from "../Tooltip/TooltipBubble.vue"` resolves to.
export default unsupported("TooltipBubble");
