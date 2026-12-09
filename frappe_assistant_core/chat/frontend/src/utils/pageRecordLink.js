/**
 * Links from a page to a record. The route is built here, and checked again by the host before a
 * personal page's link opens, so a page can only ever reach /app/<doctype>/<name> on this site.
 */

const DOCTYPE_PATTERN = /^[A-Za-z][A-Za-z0-9 _-]{0,139}$/;
const MAX_NAME_LENGTH = 140;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

/** Whether a doctype and a name may be linked: a name of "." or ".." would climb out of the route. */
export function isRecordTarget(doctype, name) {
	if (typeof doctype !== "string" || !DOCTYPE_PATTERN.test(doctype)) return false;
	if (typeof name !== "string" && typeof name !== "number") return false;
	const text = String(name);
	if (text.length < 1 || text.length > MAX_NAME_LENGTH || CONTROL_CHARACTERS.test(text)) return false;
	return text !== "." && text !== "..";
}

/** The route of a record in this site's Desk, or null when the target is not allowed. */
export function recordRoute(doctype, name) {
	if (!isRecordTarget(doctype, name)) return null;
	// As Desk's frappe.router.slug: spaces only, so "Job_Card" stays job_card.
	const slug = doctype.toLowerCase().replace(/ /g, "-");
	return `/app/${slug}/${encodeURIComponent(String(name))}`;
}

/**
 * fac.link(doctype, name, label?). With `openRecord`, a click hands the record to it, for a page
 * whose frame cannot open tabs; without it the anchor opens a new tab. A doctype or name that may
 * not be linked, such as null for a doctype the viewer cannot read, gives plain text.
 */
export function makeLink(openRecord) {
	return function link(doctype, name, label) {
		const text = String(label ?? name);
		const route = recordRoute(doctype, name);
		if (!route) {
			const span = document.createElement("span");
			span.textContent = text;
			return span;
		}
		const a = document.createElement("a");
		a.className = "mk-link";
		a.href = route;
		a.target = "_blank";
		a.rel = "noopener";
		a.textContent = text;
		if (openRecord) {
			a.addEventListener("click", (event) => {
				event.preventDefault();
				openRecord(doctype, String(name));
			});
		}
		return a;
	};
}
