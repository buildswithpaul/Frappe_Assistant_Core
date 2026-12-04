import { __ } from "@/utils/i18n";

/**
 * The ⋯ menu of a connection row. Each key is the event the page handles for that row, so a
 * menu pick cannot diverge from the page's other controls.
 * The managed row can only be tested: it is not the user's to disable, edit or remove.
 */
export function connectionMenuItems({ managed, enabled, handEntered }) {
	if (managed) return [{ key: "test", label: __("Test") }];
	return [
		{ key: "toggle", label: enabled ? __("Disable") : __("Enable") },
		...(handEntered ? [{ key: "edit", label: __("Edit") }] : []),
		{ key: "remove", label: __("Remove"), danger: true },
		{ key: "test", label: __("Test") },
	];
}
