// A connection's access level is not stored. It is derived from the per-tool
// settings: a tool is "off" when blocked (visibility) or when its preference is
// "block"; change tools carry the level, read tools only ever deviate from it.
export const LEVELS = ["read_only", "ask", "full"];

// Tie-break order when change tools split evenly between levels.
const TIE_ORDER = ["ask", "read_only", "full"];

const isOff = (name, preferences, blocked) => blocked.has(name) || preferences[name] === "block";

function changeToolLevel(name, preferences, blocked) {
	if (isOff(name, preferences, blocked)) return "read_only";
	return preferences[name] === "always_allow" ? "full" : "ask";
}

function mostCommonLevel(values) {
	const counts = Object.fromEntries(LEVELS.map((level) => [level, 0]));
	values.forEach((value) => {
		counts[value] += 1;
	});
	const top = Math.max(...Object.values(counts));
	return TIE_ORDER.find((level) => counts[level] === top);
}

export function deriveAccess({ tools, preferences = {}, blocked = new Set() }) {
	const state = {};
	const changeLevels = {};
	tools.forEach(({ name, read_only: readOnly }) => {
		if (readOnly) {
			state[name] = {
				kind: "read",
				on: !isOff(name, preferences, blocked),
				asks: preferences[name] === "ask",
			};
			return;
		}
		const value = changeToolLevel(name, preferences, blocked);
		changeLevels[name] = value;
		state[name] = { kind: "change", on: value !== "read_only", asks: value === "ask" };
	});

	const changeNames = Object.keys(changeLevels);
	const level = changeNames.length ? mostCommonLevel(Object.values(changeLevels)) : null;
	const exceptions = tools
		.map((tool) => tool.name)
		.filter((name) => {
			const entry = state[name];
			return entry.kind === "change" ? changeLevels[name] !== level : !entry.on || entry.asks;
		});
	return { level, exceptions, state };
}

// The writes that make `level` true: read tools keep whatever visibility they
// have, change tools are blocked only for read_only and otherwise get a preference.
// The blocked list is sent as a full replacement, so names in `current.blocked`
// that are not in `tools` (stale or momentarily missing) are kept, never unhidden.
export function levelWrites(level, tools, { blocked = new Set() } = {}) {
	const writes = { blocked: [], preferences: {} };
	tools.forEach(({ name, read_only: readOnly }) => {
		if (readOnly) {
			if (blocked.has(name)) writes.blocked.push(name);
		} else if (level === "read_only") {
			writes.blocked.push(name);
		} else {
			writes.preferences[name] = level === "full" ? "always_allow" : "ask";
		}
	});
	const listed = new Set(tools.map((tool) => tool.name));
	blocked.forEach((name) => {
		if (!listed.has(name)) writes.blocked.push(name);
	});
	return writes;
}
