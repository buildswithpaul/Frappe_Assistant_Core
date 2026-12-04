/**
 * Retarget FAC Chat's page-level CSS for a shadow root (widget build only).
 * Inside a shadow root :root and html/body match nothing, so tokens would
 * never apply and theme switches would never land.
 *
 *   [data-theme="dark"] x                      -> :host([data-theme="dark"]) x
 *   [data-theme="dark"]:not(.high-contrast) x  -> :host([data-theme="dark"]:not(.high-contrast)) x
 *
 * The rest of the theme's compound goes inside :host(): `:host(X):not(Y)` never matches.
 * It runs at OnceExit, after postcssScope has scoped frappe-ui's stylesheets to .fac-fui
 * (that plugin reads the unretargeted :root and [data-theme] selectors).
 */
// A theme attribute, then the rest of its compound: anything up to a combinator, with
// parenthesised arguments (one level of nesting) taken whole.
const THEME = /(?:html)?\[data-theme=["']?([\w-]+)["']?\]((?:[^\s>+~(),]|\((?:[^()]|\([^()]*\))*\))*)/g;
const PAGE_ONLY = new Set(["html", "body", "#app"]);

export function postcssShadowHost() {
	return {
		postcssPlugin: "fac-shadow-host",
		OnceExit(root) {
			root.walkRules((rule) => {
				const kept = rule.selectors.filter((s) => !PAGE_ONLY.has(s.trim()));
				if (kept.length === 0) {
					rule.remove();
					return;
				}
				rule.selectors = kept.map((s) =>
					s
						.replace(/:root\b/g, ":host")
						.replace(THEME, (_m, theme, rest) => `:host([data-theme="${theme}"]${rest})`)
				);
			});
		},
	};
}
postcssShadowHost.postcss = true;
