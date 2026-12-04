/**
 * The theme the app last showed, read by the inline script in index.html so the
 * next launch paints the right background before any CSS or script loads,
 * instead of flashing white (or light, for a dark-theme user) at startup.
 * index.html repeats this key: it runs before modules, so it cannot import it.
 */
export const BOOT_PAINT_KEY = "fac_chat_paint";
const BOOT_PAINT_ATTR = "data-boot-paint";

/**
 * Remember the theme for the next launch, and hand the root background back to
 * the stylesheet now that the real theme is applied.
 *
 * @param {string} theme the effective theme: "light", "dark" or "high-contrast"
 * @param {{ doc?: Document, storage?: Storage }} [env] injectable for tests
 */
export function rememberPaint(theme, { doc = document, storage = globalThis.localStorage } = {}) {
	doc.documentElement.removeAttribute(BOOT_PAINT_ATTR);
	try {
		storage?.setItem(BOOT_PAINT_KEY, theme === "dark" ? "dark" : "light");
	} catch {
		// Private mode or a full quota: the next launch falls back to the OS setting.
	}
}
