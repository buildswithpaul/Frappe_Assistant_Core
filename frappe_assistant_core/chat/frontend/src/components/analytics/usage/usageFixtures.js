/** A `breakdown` window as FAC Cloud sends it to an admin, shared by the usage specs. */

export const NOW = new Date(2026, 11, 27, 12);

// The 13 complete days of the cycle before NOW: Dec 14 to Dec 26.
const DAYS = Array.from({ length: 13 }, (_, i) => `2026-12-${14 + i}`);

export function person(over = {}) {
	return {
		kind: "person",
		user_id: "asha@example.com",
		full_name: "Asha Rao",
		credits: 1300,
		groups: { chat: 1300 },
		sources: { Chat: 1300 },
		models: { "claude-sonnet-5": 1300 },
		daily: Object.fromEntries(DAYS.map((day) => [day, { chat: 100 }])),
		...over,
	};
}

export function win(over = {}) {
	return { start: "2026-12-14", end: "2026-12-27", used: 1400, quota: 5000, spenders: [person()], ...over };
}
