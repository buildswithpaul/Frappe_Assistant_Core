/**
 * Words one tool call as a step: "Looking up Sales Invoice" while it runs, "Looked up Sales Invoice"
 * once done. The past tense of a write is used only when the write happened. Pure.
 *
 * Each sentence is a literal `__()` call, so Frappe's extractor finds it, inside a function, so it is
 * translated when read.
 */

import { __, MARK, splitAround } from "@/utils/i18n";
import { formatToolName } from "@/utils/toolLabel";
import { baseToolName } from "@/utils/toolNames";
import { isDryRun, toolResult } from "@/utils/toolResult";

const TARGET_MAX = 80;

// A read that ended without succeeding keeps the past wording. One the person has not allowed, or
// turned down, never ran, so it shows the tool's bare name instead.
const ENDED_WITHOUT_SUCCESS = new Set(["error", "cancelled", "stopped"]);

// A value fit to print, or "" for one that is missing, blank, or not a string or number.
const printable = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

const clip = (text) => (text.length > TARGET_MAX ? `${text.slice(0, TARGET_MAX - 1)}…` : text);

function doctypeOf(block) {
	const doctype = printable(block.input?.doctype);
	return doctype && __(doctype);
}

// "doctype name", or "" unless both are known.
function recordOf(block, name) {
	const doctype = doctypeOf(block);
	return doctype && printable(name) ? `${doctype} ${printable(name)}` : "";
}

const inputName = (block) => block.input?.name || block.input?.docname;
const writtenName = (block) => toolResult(block).name || inputName(block);
const searchText = ({ input }) => printable(input?.query) || printable(input?.txt) || printable(input?.search_term);

// A new record has no name until it is saved, so only a success names it.
const writtenRecord = (block, status) =>
	(status === "success" && recordOf(block, writtenName(block))) || doctypeOf(block);

/**
 * A step's `target` fills the sentence's {0} ("" when the call lacks it), and `sentence` picks the
 * wording for a status, or nothing when no wording is true.
 */
function read(running, done, { target, successOnly = false } = {}) {
	return {
		target,
		sentence(status) {
			if (status === "running") return running();
			const past = status === "success" || (!successOnly && ENDED_WITHOUT_SUCCESS.has(status));
			return past ? done() : null;
		},
	};
}

function write(running, succeeded, otherwise, { target = writtenRecord, checked } = {}) {
	return {
		target,
		sentence(status, block) {
			// A write waiting on its card is still being prepared.
			if (status === "running" || status === "waiting") return running();
			if (status !== "success") return otherwise();
			return checked && isDryRun(block) ? checked() : succeeded(block);
		},
	};
}

const preparing = () => __("Preparing {0}", [MARK]);
const prepared = () => __("Prepared {0}", [MARK]);
const checked = () => __("Checked {0}", [MARK]);

const DOCUMENT_ACTIONS = {
	submit: () => __("Submitted {0}", [MARK]),
	cancel: () => __("Cancelled {0}", [MARK]),
	amend: () => __("Amended {0}", [MARK]),
};

const WRITES = {
	create_document: write(preparing, () => __("Created {0}", [MARK]), prepared, { checked }),
	update_document: write(preparing, () => __("Updated {0}", [MARK]), prepared, { checked }),
	document_action: write(
		preparing,
		(block) => DOCUMENT_ACTIONS[String(block.input?.action || "submit").trim().toLowerCase()]?.(),
		prepared,
		{ checked },
	),
	delete_document: write(
		() => __("Preparing to delete {0}", [MARK]),
		() => __("Deleted {0}", [MARK]),
		() => __("Delete {0}", [MARK]),
		{ target: (block) => recordOf(block, writtenName(block)) },
	),
};

const SEARCH = read(
	() => __("Searching for “{0}”", [MARK]),
	() => __("Searched for “{0}”", [MARK]),
	{ target: searchText },
);

const READS = {
	list_documents: read(
		() => __("Looking up {0}", [MARK]),
		() => __("Looked up {0}", [MARK]),
		{ target: doctypeOf },
	),
	get_document: read(
		() => __("Reading {0}", [MARK]),
		() => __("Read {0}", [MARK]),
		{ target: (block) => recordOf(block, inputName(block)) },
	),
	get_doctype_info: read(
		() => __("Checking the {0} fields", [MARK]),
		() => __("Checked the {0} fields", [MARK]),
		{ target: doctypeOf },
	),
	search_documents: SEARCH,
	search: SEARCH,
	search_link: SEARCH,
	run_database_query: read(
		() => __("Querying your data"),
		() => __("Queried your data"),
	),
	run_python_code: read(
		() => __("Running a calculation"),
		() => __("Ran a calculation"),
	),
	run_script: read(
		() => __("Running a script"),
		() => __("Ran a script"),
	),
	generate_report: read(
		() => __("Running the {0} report", [MARK]),
		() => __("Ran the {0} report", [MARK]),
		{ target: (block) => printable(block.input?.report_name) },
	),
	generate_document: read(
		() => __("Making your PDF"),
		() => __("Made your PDF"),
		{ successOnly: true },
	),
	browser_get_page_context: read(
		() => __("Looking at your page"),
		() => __("Looked at your page"),
	),
};

// Any other tool, and a known one whose call lacks what its sentence names.
const OTHER_TOOL = read(
	() => __("Using {0}", [MARK]),
	() => __("Used {0}", [MARK]),
	{ target: (block) => formatToolName(block.tool_name), successOnly: true },
);

function phrased(sentence, target = null) {
	const [prefix, suffix] = splitAround(sentence);
	const parts = suffix === undefined ? { prefix, target: null, suffix: "" } : { prefix, target, suffix };
	return { ...parts, text: parts.prefix + (parts.target ?? "") + parts.suffix };
}

// Null when this step has nothing true to say about the call.
function phraseFrom(step, block, status) {
	const target = step?.target?.(block, status);
	if (!step || target === "") return null;
	const sentence = step.sentence(status, block);
	return sentence ? phrased(sentence, target && clip(target)) : null;
}

/**
 * The words for one tool_call block. `status` is what the words may claim: "running", "waiting",
 * "stopped", "success", "error", "declined" or "cancelled".
 *
 * Returns `{prefix, target, suffix, text}`: `target` is the part to emphasise (or null), and `text`
 * is the three joined.
 */
export function stepPhrase(block, { status }) {
	const step = WRITES[baseToolName(block.tool_name)] || READS[block.tool_name];
	return (
		phraseFrom(step, block, status) ??
		phraseFrom(OTHER_TOOL, block, status) ??
		phrased(clip(formatToolName(block.tool_name)))
	);
}
