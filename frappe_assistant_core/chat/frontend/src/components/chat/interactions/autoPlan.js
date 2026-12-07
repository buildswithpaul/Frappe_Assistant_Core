/**
 * The build plan AR showed without asking: in auto-approve mode propose_build_plan returns the
 * plan as its result instead of raising a card (assistant_runtime/agent/build_plan.py).
 */
const PLAN_TOOL = "propose_build_plan";

function resultObject(result) {
	if (result && typeof result === "object" && !Array.isArray(result)) return result;
	const text = Array.isArray(result) ? result.map((part) => part?.text || "").join("") : result;
	if (typeof text !== "string" || !text.trim().startsWith("{")) return null;
	try {
		return JSON.parse(text);
	} catch {
		return null;
	}
}

/** `{summary, changes}` of a plan shown without asking, from its tool_call block; null otherwise. */
export function autoApprovedPlan(block) {
	if (block?.type !== "tool_call" || block.tool_name !== PLAN_TOOL) return null;
	const plan = resultObject(block.result)?.auto_approved_plan;
	if (!plan || !Array.isArray(plan.changes)) return null;
	return { summary: typeof plan.summary === "string" ? plan.summary : "", changes: plan.changes };
}
