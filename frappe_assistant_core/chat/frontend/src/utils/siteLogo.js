// This site's own logo, resolved once on the server (boot key `site_logo` for the SPA, the access
// gate's `site_logo` for the widget). The launcher and the lazily-loaded panel come from one
// widget build, so this module-level value is shared between them.
let override;

/** @returns {string|null} the logo address, or null when there is none. */
export function getSiteLogo() {
	if (override !== undefined) return override;
	return typeof window.site_logo === "string" && window.site_logo ? window.site_logo : null;
}

/** @param {string|null|undefined} url - the access gate's logo; blank means none, undefined clears it. */
export function setSiteLogo(url) {
	if (url === undefined) {
		override = undefined;
		return;
	}
	override = typeof url === "string" && url ? url : null;
}
