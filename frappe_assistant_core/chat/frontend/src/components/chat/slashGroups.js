// Pure grouping for the `/` menu: Pinned -> packs -> connected servers -> Other.

export const PINNED_LIMIT = 5;
export const PACK_LIMIT = 4;
export const SERVER_LIMIT = 5;
export const OTHER_LIMIT = 5;

export const PACK_META = {
	manufacturing: { label: "Manufacturing Pack", icon: "🏭" },
	"retail-distribution": { label: "Retail & Distribution Pack", icon: "🛒" },
	services: { label: "Services Pack", icon: "💼" },
	healthcare: { label: "Healthcare Pack", icon: "🩺" },
	construction: { label: "Construction Pack", icon: "🏗️" },
	education: { label: "Education Pack", icon: "🎓" },
};

const SERVER_ICON = "🔌";
// AR stamps its own (plan and pack) prompts with this server; they are built in,
// never a connection's, so they file under Pinned, their pack or Other.
export const PLATFORM_SERVER = "platform";
const PACK_ORDER = Object.keys(PACK_META);

export function matchesQuery(t, q) {
	if (!q) return true;
	const needle = q.toLowerCase();
	return [t.title, t.name, t.description].some((v) => (v || "").toLowerCase().includes(needle));
}

const isServerPrompt = (t) => Boolean(t.server) && t.server !== PLATFORM_SERVER;

function packRank(key) {
	const i = PACK_ORDER.indexOf(key);
	return i === -1 ? 99 : i;
}

function bucketBy(items, keyOf) {
	const buckets = new Map();
	for (const t of items) {
		const key = keyOf(t);
		if (!buckets.has(key)) buckets.set(key, []);
		buckets.get(key).push(t);
	}
	return buckets;
}

/**
 * @param {Array} templates objects with name, title, description, pack, server
 * @param {Object} options
 * @param {Iterable<string>} options.pinned pinned template names
 * @param {Iterable<string>|null} options.usableServers servers that are enabled and Active,
 *   or null while the connection list is not known (not loaded, failed, AR unreachable)
 * @param {Iterable<string>} options.managedServers usable servers that are managed (sorted first)
 * @param {string} options.query
 * @returns {{pinned: Array, packs: Array, servers: Array, other: Array}}
 */
export function groupTemplates(
	templates,
	{ pinned = [], usableServers = null, managedServers = [], query = "" } = {}
) {
	const pinnedSet = new Set(pinned);
	const usable = usableServers ? new Set(usableServers) : null;
	const managed = new Set(managedServers);

	// A prompt from a server that is disabled, expired or gone must not be offered;
	// until the list is known, nothing is withheld on a guess.
	const offered = (t) => !usable || !isServerPrompt(t) || usable.has(t.server);
	const visible = templates.filter((t) => offered(t) && matchesQuery(t, query));

	const pinnedItems = visible.filter((t) => pinnedSet.has(t.name)).slice(0, PINNED_LIMIT);
	const rest = visible.filter((t) => !pinnedSet.has(t.name));

	const packBuckets = bucketBy(
		rest.filter((t) => t.pack),
		(t) => t.pack
	);
	const packs = [...packBuckets.keys()]
		.sort((a, b) => packRank(a) - packRank(b))
		.map((key) => {
			const meta = PACK_META[key] || { label: key, icon: "📦" };
			return { key, label: meta.label, icon: meta.icon, items: packBuckets.get(key).slice(0, PACK_LIMIT) };
		});

	const serverBuckets = bucketBy(
		rest.filter((t) => !t.pack && isServerPrompt(t)),
		(t) => t.server
	);
	const servers = [...serverBuckets.keys()]
		.sort((a, b) => managed.has(b) - managed.has(a) || a.localeCompare(b))
		.map((key) => ({
			key,
			label: key,
			icon: SERVER_ICON,
			items: serverBuckets.get(key).slice(0, SERVER_LIMIT),
		}));

	const other = rest.filter((t) => !t.pack && !isServerPrompt(t)).slice(0, OTHER_LIMIT);

	return { pinned: pinnedItems, packs, servers, other };
}

/** Sections in render order, each with the flat index of its first row. */
export function toSections(groups) {
	const sections = [];
	if (groups.pinned.length) sections.push({ key: "pinned", label: "Pinned", items: groups.pinned });
	for (const g of groups.packs) sections.push({ ...g, key: `pack-${g.key}` });
	for (const g of groups.servers) sections.push({ ...g, key: `server-${g.key}` });
	if (groups.other.length) sections.push({ key: "other", label: "Other", items: groups.other });
	let startIndex = 0;
	return sections.map((s) => {
		const withStart = { ...s, startIndex };
		startIndex += s.items.length;
		return withStart;
	});
}
