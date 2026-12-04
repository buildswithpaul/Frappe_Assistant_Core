/**
 * Tool-name and interrupt helpers shared by the stores, composables and approval cards.
 */

// A second connection's tools arrive prefixed ("prod_create_document"); the base name decides.
const WRITE_TOOL_NAMES = ["create_document", "update_document", "delete_document", "document_action"];

export function baseToolName(toolName) {
	if (typeof toolName !== "string") return "";
	return WRITE_TOOL_NAMES.find((name) => toolName === name || toolName.endsWith(`_${name}`)) || toolName;
}

/**
 * A key AR sent with the approval: the block's own copy first, else the interrupt reason it came in.
 * A live block lifts the keys to its top level; a block rebuilt from the server (a completed turn,
 * a reload, a live join) or stored before that lift keeps them only under `interrupts[0].reason`.
 */
export function reasonField(block, key) {
	return block?.[key] ?? block?.interrupts?.[0]?.reason?.[key] ?? null;
}

// AR flags writes to customisation doctypes on the interrupt reason.
export function isCustomisationRisk(block) {
	return reasonField(block, "risk") === "customisation";
}

// AR's approval level for a leveled write ("R2" or "R3"); absent for every other approval.
export function approvalLevel(block) {
	return reasonField(block, "level");
}

// "Don't ask again" is never offered where AR would still ask: customisations and R3 writes.
export function canTrust(block) {
	return !isCustomisationRisk(block) && approvalLevel(block) !== "R3";
}
