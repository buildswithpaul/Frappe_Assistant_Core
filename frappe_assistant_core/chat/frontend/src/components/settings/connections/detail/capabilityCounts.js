const NOT_MEASURED = "not measured yet";

// null means AR has never measured this server, which is not the same as
// having none: "0 tools" would tell the user a server offers nothing.
export function countLabel(count, singular, plural) {
	if (count === null || count === undefined) return NOT_MEASURED;
	return `${count} ${count === 1 ? singular : plural}`;
}

const KINDS = [
	{ key: "tools", field: "tool_count", singular: "tool", plural: "tools" },
	{ key: "skills", field: "skill_count", singular: "skill", plural: "skills" },
	{ key: "prompts", field: "prompt_count", singular: "prompt", plural: "prompts" },
	{ key: "resources", field: "resource_count", singular: "resource", plural: "resources" },
];

export function capabilityCounts(row) {
	return KINDS.map(({ key, field, singular, plural }) => {
		const count = row?.[field] ?? null;
		return { key, count, label: countLabel(count, singular, plural) };
	});
}

// Older AR builds send none of the count fields. That is "we cannot say", which
// a row hides, as opposed to null, which AR sent and means "not measured yet".
export function hasCountFields(row) {
	return KINDS.some(({ field }) => row && field in row);
}
