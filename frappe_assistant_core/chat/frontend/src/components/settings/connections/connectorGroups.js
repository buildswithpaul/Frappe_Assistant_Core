/**
 * Arranges the connection rows for the ledger: rows that came from one catalog
 * connector share a group; every other row stands alone. Entries keep the
 * order in which their first row appears, so a group sits where its first
 * app sits.
 *
 * A row whose connector has left the catalog (retired) still groups, under its
 * slug, because the grant behind it is still one grant.
 *
 * A connector with a single app is just one connection: it renders as a plain
 * row carrying the connector's logo, with no group header above it.
 */
export function groupConnections(connections, connectors) {
	const bySlug = new Map((connectors || []).map((c) => [c.slug, c]));
	const groups = new Map();
	const entries = [];

	for (const row of connections) {
		if (!row.connector) {
			entries.push(singleRow(row, null));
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
	return entries.map((entry) =>
		entry.kind === "group" && entry.rows.length === 1 ? singleRow(entry.rows[0], entry.icon) : entry
	);
}

function singleRow(row, icon) {
	return { kind: "row", key: row.server_name, row, icon };
}

/**
 * The logo of one connection row: its app's icon (the row's `connector` + `connector_app`), with the
 * connector's icon behind it for when the app has none, left the catalog or fails to load.
 * A row added by URL, or from a retired connector, has neither and shows its name's letter.
 */
export function rowLogo(row, connectors) {
	const connector = row.connector ? (connectors || []).find((c) => c.slug === row.connector) : null;
	const app = connector?.apps?.find((a) => a.app_key === row.connector_app);
	const connectorIcon = connector?.icon || null;
	const icon = app?.icon || connectorIcon;
	return { icon, fallbackIcon: icon === connectorIcon ? null : connectorIcon, title: row.server_name };
}
