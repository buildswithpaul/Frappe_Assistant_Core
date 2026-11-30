// The writes behind one fine-tune control. Every result has the same shape as
// levelWrites: `blocked` is the full replacement list (null when it does not
// change) and `preferences` maps bare tool names to their new value.

// The level's value for a change tool; with no level to follow it asks.
const levelPreference = (level) => (level === "full" ? "always_allow" : "ask");

// Turning a change tool on writes the level's value whatever is stored, so a
// stale "always_allow" kept under Read only cannot come back without asking.
// On the managed connection, switching a change tool on removes it from the
// blocked list (the caller's `blocked` write). Its stored preference "block"
// is rewritten to the level's value ("ask" unless full), the safe direction;
// any other stored value is left alone and nothing is written, so smart
// approvals keep applying. A read tool only needs a stored "block" cleared,
// and then runs freely, as read tools do by default.
function turnOnPreference(entry, { level, managed, stored }) {
	if (entry.on) return null;
	if (entry.kind === "read" || managed) {
		if (stored !== "block") return null;
		return entry.kind === "read" ? "always_allow" : levelPreference(level);
	}
	return levelPreference(level);
}

export function switchWrites(
	names,
	on,
	{ state, level, managed = false, preferences = {}, blocked = new Set() }
) {
	const next = new Set(blocked);
	const writes = { blocked: null, preferences: {} };
	names.forEach((name) => {
		if (!on) {
			next.add(name);
			return;
		}
		next.delete(name);
		const value = turnOnPreference(state[name], { level, managed, stored: preferences[name] });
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
