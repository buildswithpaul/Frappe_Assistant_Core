/**
 * Arranges the connection rows for the ledger: rows that came from one catalog
 * connector share a group; every other row stands alone. Entries keep the
 * order in which their first row appears, so a group sits where its first
 * app sits.
 *
 * A row whose connector has left the catalog (retired) still groups, under its
 * slug, because the grant behind it is still one grant.
 */
export function groupConnections(connections, connectors) {
	const bySlug = new Map((connectors || []).map((c) => [c.slug, c]));
	const groups = new Map();
	const entries = [];

	for (const row of connections) {
		if (!row.connector) {
			entries.push({ kind: "row", key: row.server_name, row });
			continue;
		}
		let group = groups.get(row.connector);
		if (!group) {
			const catalog = bySlug.get(row.connector);
			group = {
				kind: "group",
				key: `connector:${row.connector}`,
				slug: row.connector,
				title: catalog?.title || row.connector,
				icon: catalog?.icon || null,
				rows: [],
			};
			groups.set(row.connector, group);
			entries.push(group);
		}
		group.rows.push(row);
	}
	return entries;
}
