/**
 * The app directory model: one entry per enabled app of every catalog
 * connector, and the sections the Connections page lays them out in.
 * Pure functions over `store.connectors` and `store.connections`.
 */

import { __ } from "@/utils/i18n";

import { needsReauth } from "../detail/connectionStatus";
import { releaseBadge, tileStateLine } from "./connectorState";

export const CATEGORY_ORDER = ["Productivity", "Communication", "CRM", "Developer", "Finance", "Support", "Other"];

// Literal keys so the category titles extract for translation.
const CATEGORY_TITLES = {
	Productivity: () => __("Productivity"),
	Communication: () => __("Communication"),
	CRM: () => __("CRM"),
	Developer: () => __("Developer"),
	Finance: () => __("Finance"),
	Support: () => __("Support"),
	Other: () => __("Other"),
};

const OTHER = "Other";

/** A category's translated title, for its section heading and its chip. */
export const categoryTitle = (category) => CATEGORY_TITLES[category]();

// A category outside the known list reads as Other, so no app drops out.
const sectionCategory = (entry) => (CATEGORY_ORDER.includes(entry.category) ? entry.category : OTHER);

function appState(app, row) {
	return row && needsReauth(row) ? "reauth" : app.state;
}

function viaOf(connector) {
	return (connector.apps || []).length > 1 ? { title: connector.title, icon: connector.icon || null } : null;
}

function toEntry(connector, app, connections) {
	const row = connections.find((c) => c.connector === connector.slug && c.connector_app === app.app_key);
	const icon = app.icon || connector.icon || null;
	const locked = connector.plan_allowed === false;
	return {
		id: `${connector.slug}:${app.app_key}`,
		slug: connector.slug,
		appKey: app.app_key,
		name: app.app_name,
		description: app.description,
		icon,
		fallbackIcon: connector.icon && connector.icon !== icon ? connector.icon : null,
		category: app.category || connector.category || OTHER,
		featured: Boolean(app.featured),
		sortOrder: app.sort_order ?? 0,
		isNew: Boolean(app.is_new),
		state: appState(app, row),
		serverName: row?.server_name || null,
		connector,
		via: viaOf(connector),
		locked,
		lockLine: locked ? tileStateLine(connector) : "",
		releaseBadge: releaseBadge(connector),
	};
}

/** AR lists only enabled apps, so every listed app becomes an entry. */
export function toAppEntries(connectors, connections) {
	return (connectors || []).flatMap((connector) =>
		(connector.apps || []).map((app) => toEntry(connector, app, connections || []))
	);
}

export function matchesQuery(entry, query) {
	const needle = String(query || "").trim().toLowerCase();
	if (!needle) return true;
	return [entry.name, entry.connector?.title, entry.description].some((text) =>
		(text || "").toLowerCase().includes(needle)
	);
}

const byOrder = (a, b) => a.sortOrder - b.sortOrder || (a.name || "").localeCompare(b.name || "");

const sorted = (entries) => [...entries].sort(byOrder);

/** Categories that have apps, in CATEGORY_ORDER. */
export function directoryCategories(entries) {
	const present = new Set(entries.map(sectionCategory));
	return CATEGORY_ORDER.filter((category) => present.has(category));
}

const categorySection = (entries, category) => ({
	id: category.toLowerCase(),
	title: categoryTitle(category),
	apps: sorted(entries.filter((entry) => sectionCategory(entry) === category)),
});

export function directorySections(entries, { category = "", query = "" } = {}) {
	if (String(query || "").trim()) {
		return [{ id: "results", title: __("Results"), apps: sorted(entries.filter((e) => matchesQuery(e, query))) }];
	}
	if (category) {
		return directoryCategories(entries).includes(category) ? [categorySection(entries, category)] : [];
	}
	const featured = entries.filter((entry) => entry.featured);
	const sections = directoryCategories(entries).map((name) => categorySection(entries, name));
	return featured.length ? [{ id: "featured", title: __("Featured"), apps: sorted(featured) }, ...sections] : sections;
}
