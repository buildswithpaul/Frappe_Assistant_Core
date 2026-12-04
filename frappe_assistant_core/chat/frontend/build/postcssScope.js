/**
 * Confine one stylesheet to the elements inside `scope`.
 *
 * frappe-ui's Tailwind theme sets :root variables, element base styles and utilities that
 * share FAC's names with other values (`text-sm`, `shadow-sm`…), so its stylesheet may only
 * reach the pages that opt in. Vite loads the PostCSS config once for every stylesheet,
 * which is why the plugin checks the file itself. It runs at OnceExit, after Tailwind has
 * expanded the stylesheet's directives into rules.
 *
 *   :root                     -> .fac-fui
 *   [data-theme="dark"]       -> [data-theme="dark"]:not(.high-contrast) .fac-fui
 *   [data-theme="dark"] x     -> [data-theme="dark"]:not(.high-contrast) .fac-fui x
 *   html, body                -> dropped
 *   anything else             -> .fac-fui anything-else
 *
 * `themeExcept` keeps a theme rule from applying while that class is on <html>; FAC's
 * high-contrast class outranks the dark theme, as it does in quiet-ledger.css.
 *
 * `weightless` is for a base layer: it puts what the scoping adds inside :where(), so the rules
 * keep their own specificity and FAC's utilities still beat them inside the scope.
 *
 *   [data-theme="dark"] x     -> [data-theme="dark"]:not(:where(.high-contrast)) :where(.fac-fui) x
 *   anything else             -> :where(.fac-fui) anything-else
 *
 * The theme variables on the scope element itself keep their selectors either way: they style
 * nothing, and the bridge stylesheet restates those exact selectors to override them.
 */
// A theme attribute on <html> leads the selector; group 2 is the rest of that compound.
const THEME = /^(?:html|:root)?\[data-theme=["']?([\w-]+)["']?\]([^\s>+~]*)/;
const PAGE_ONLY = new Set(["html", "body"]);

export function postcssScope({ file, scope, themeExcept, weightless = false }) {
	const themeGuard = themeExcept ? `:not(${themeExcept})` : "";
	const descendantGuard = themeExcept && weightless ? `:not(:where(${themeExcept}))` : themeGuard;
	const prefix = weightless ? `:where(${scope})` : scope;

	function rewrite(selector) {
		if (selector === scope || selector.startsWith(`${scope} `)) return selector;
		if (selector === ":root") return scope;
		const theme = selector.match(THEME);
		if (theme) {
			const html = `[data-theme="${theme[1]}"]${theme[2]}`;
			const rest = selector.slice(theme[0].length);
			if (!rest) return `${html}${themeGuard} ${scope}`;
			return `${html}${descendantGuard} ${prefix}${rest}`;
		}
		return `${prefix} ${selector}`;
	}

	return {
		postcssPlugin: "fac-scope",
		OnceExit(root) {
			if (!root.source?.input?.file?.endsWith(file)) return;
			root.walkRules((rule) => {
				if (rule.parent.type === "atrule" && /keyframes$/i.test(rule.parent.name)) return;
				const kept = rule.selectors.filter((s) => !PAGE_ONLY.has(s.trim()));
				if (kept.length === 0) {
					rule.remove();
					return;
				}
				rule.selectors = kept.map((s) => rewrite(s.trim()));
			});
		},
	};
}
postcssScope.postcss = true;
