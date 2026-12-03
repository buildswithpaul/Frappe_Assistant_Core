import { ref } from "vue";
import { api } from "@/api/client";
import { reasonField } from "@/utils/toolNames";
import { goesLiveFields } from "./customisation";
import { editedFields } from "./edits";
import { flattenInput, isChildTable, isCodeField } from "./helpers";
import { rowCodeTables } from "./rowCode";

/**
 * Current stored values of the code fields an update_document call is about to change, and the
 * stored rows of its child tables that hold code, so the card can diff old against new, plus the
 * code an update switches on, so the user sees what goes live. `current` stays null for any other tool, for a connected app's call, and when the fetch fails, and the card then
 * shows the new code alone; `failed` tells a failed fetch apart from one still in flight, and
 * `loading` is true while code that goes live is still being fetched.
 */
export function useCurrentCode(getBlock) {
	const current = ref(null);
	const failed = ref(false);
	const loading = ref(false);

	async function load() {
		const block = getBlock();
		if (!block.input) return;
		// A connected app's write acts on that app's records; what this site stores under the same
		// name is not what it changes.
		if (reasonField(block, "app_tool")) return;
		const live = goesLiveFields(block.tool_name, block.input);
		if (block.tool_name !== "update_document" && !live.length) return;
		const flat = flattenInput(block.input);
		const { doctype, name } = flat;
		if (typeof doctype !== "string" || typeof name !== "string") return;
		// An edit's field is fetched too: the card applies the edit to the stored text to show the result.
		const changed = [
			...Object.keys(flat).filter((k) => isCodeField(k, doctype, flat) && typeof flat[k] === "string"),
			...editedFields(block.input).filter((k) => isCodeField(k, doctype, flat)),
		];
		// Child tables whose rows hold code come back row by row, so the card diffs each row.
		const tables = block.tool_name === "update_document" ? rowCodeTables(doctype).filter((t) => isChildTable(flat[t])) : [];
		const fields = [...new Set([...changed, ...tables, ...live])];
		if (!fields.length) return;
		loading.value = live.length > 0;
		try {
			current.value = await api.tools.currentCode(doctype, name, fields);
		} catch {
			current.value = null;
			failed.value = true;
		} finally {
			loading.value = false;
		}
	}

	load();

	return { current, failed, loading };
}
