// The writes behind one fine-tune control. Every result has the same shape as
// levelWrites: `blocked` is the full replacement list (null when it does not
// change) and `preferences` maps bare tool names to their new value.

// Turning a tool back on clears a stored "block" preference, which would keep it
// off. A change tool takes the connection's level (asking when there is none to
// follow); a read tool runs freely, as read tools do by default.
function turnOnPreference(entry, level, stored) {
	if (stored !== "block") return null;
	if (entry.kind === "read") return "always_allow";
	return level === "full" ? "always_allow" : "ask";
}

export function switchWrites(names, on, { state, level, preferences = {}, blocked = new Set() }) {
	const next = new Set(blocked);
	const writes = { blocked: null, preferences: {} };
	names.forEach((name) => {
		if (!on) {
			next.add(name);
			return;
		}
		next.delete(name);
		const value = turnOnPreference(state[name], level, preferences[name]);
		if (value) writes.preferences[name] = value;
	});
	const changed = next.size !== blocked.size || [...next].some((name) => !blocked.has(name));
	if (changed) writes.blocked = [...next];
	return writes;
}

// A read tool can only be told to stop asking: it shows the chip only while a
// stored "ask" makes it an exception.
export function asksWrites(name, asks, { state }) {
	const value = state[name].kind === "change" && asks ? "ask" : "always_allow";
	return { blocked: null, preferences: { [name]: value } };
}
