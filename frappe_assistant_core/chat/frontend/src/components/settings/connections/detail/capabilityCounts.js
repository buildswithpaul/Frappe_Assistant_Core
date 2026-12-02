import { __ } from "@/utils/i18n";

// Each kind's phrase for a measured count. Literal __() calls, so Frappe's extractor sees them.
const PHRASES = {
	tools: (count) => (count === 1 ? __("1 tool") : __("{0} tools", [count])),
	skills: (count) => (count === 1 ? __("1 skill") : __("{0} skills", [count])),
	prompts: (count) => (count === 1 ? __("1 prompt") : __("{0} prompts", [count])),
	resources: (count) => (count === 1 ? __("1 resource") : __("{0} resources", [count])),
};

// null means AR has never measured this server, which is not the same as
// having none: "0 tools" would tell the user a server offers nothing.
export function countLabel(count, key) {
	if (count === null || count === undefined) return __("not measured yet");
	return PHRASES[key](count);
}

const KINDS = [
	{ key: "tools", field: "tool_count" },
	{ key: "skills", field: "skill_count" },
	{ key: "prompts", field: "prompt_count" },
	{ key: "resources", field: "resource_count" },
];

export function capabilityCounts(row) {
	return KINDS.map(({ key, field }) => {
		const count = row?.[field] ?? null;
		return { key, count, label: countLabel(count, key) };
	});
}

// Older AR builds send none of the count fields. That is "we cannot say", which
// a row hides, as opposed to null, which AR sent and means "not measured yet".
export function hasCountFields(row) {
	return KINDS.some(({ field }) => row && field in row);
}
