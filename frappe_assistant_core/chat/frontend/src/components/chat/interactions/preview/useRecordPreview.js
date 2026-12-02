import { ref } from "vue";
import { api } from "@/api/client";
import { reasonField } from "@/utils/toolNames";
import { flattenInput } from "../helpers";
import { updateChanges } from "./updateChanges";

// Decided: the user's click sets `decision`; AR's resume then sets `status` to the resolution.
const isDecided = (block) => Boolean(block.decision) || (block.status != null && block.status !== "pending");

/**
 * The record FAC's own delete or update names, as it is now: `{doctype, name, fields}` to ask
 * record_preview for, or null for anything else. A connected app's tool (even another FAC site's
 * delete_document) names a record this site cannot read. A decided card asks for nothing: the
 * record may already hold what was approved, or be gone, so it keeps the call's own values.
 */
export function recordTarget(block, kind) {
	if (!block || reasonField(block, "app_tool") || isDecided(block) || !["delete", "update"].includes(kind)) return null;
	const { doctype, name, docname } = flattenInput(block.input || {});
	const id = name ?? docname;
	if (typeof doctype !== "string" || !doctype || id == null || id === "") return null;
	const fields = kind === "update" ? (updateChanges(block.input) || []).map((change) => change.field) : [];
	return { doctype, name: String(id), fields };
}

/**
 * Loads `recordTarget(getBlock(), getKind())` once. `record` stays null while it loads, for
 * anything else, and when record_preview throws (no read access, a missing record, a failed call):
 * the preview then shows what the tool call names (spec §5.6).
 */
export function useRecordPreview(getBlock, getKind) {
	const record = ref(null);

	async function load() {
		const target = recordTarget(getBlock(), getKind());
		if (!target) return;
		try {
			record.value = await api.records.preview(target.doctype, target.name, target.fields);
		} catch {
			record.value = null;
		}
	}

	load();

	return { record };
}
