// Shows a FAC Page record at /app/fac-pages/<name>: a Shared page inside a shadow root with the
// mockup kit, a personal page ("Only me") inside a sandboxed frame that reads as the user and asks
// before a change, and a draft inside a sandboxed iframe that runs no code.
(function () {
	// Desk's build version (v15 and v16 set it in the page template), so a rebuilt kit is refetched.
	const KIT_CSS_URL = `/assets/frappe_assistant_core/css/mockup_kit.css?v=${window._version_number || ""}`;
	// fac.chart and fac.report, built from the chat's pageFacBundle module (vite.pagecharts.config.js).
	const CHARTS_URL = `/assets/frappe_assistant_core/js/fac_page_charts.js?v=${window._version_number || ""}`;
	// A personal page's frame and bridge, built from the chat's pageFrameHost module
	// (vite.pageframehost.config.js).
	const FRAME_HOST_URL = `/assets/frappe_assistant_core/js/fac_page_frame_host.js?v=${window._version_number || ""}`;
	// The page's box: its style and its script's elements paint inside it and nowhere else, so a
	// fixed element cannot cover Desk. Paint containment makes the box the
	// containing block of fixed elements and clips them. It is set on a wrapper, outside the shadow
	// host, where the page's own :host rules cannot undo it. Desk already clips a page sideways at
	// its scroller, and clip, unlike auto, keeps the page's sticky headers sticking to it.
	const PAGE_FRAME_STYLE = "contain: layout paint; isolation: isolate; overflow: clip;";
	// The fac handed to the shown page's script, and how to dispose the charts it drew.
	let shown = null;
	// The personal page's frame shown, disposed when the user moves on.
	let shown_frame = null;
	// The page shown, whose theme follows Desk's unless it sets its own colours.
	let shown_data = null;

	// fac_page_draft_srcdoc and fac_page_draft_frame, inlined by render_include on page load.
	// {% include "frappe_assistant_core/assistant_core/page/fac_pages/fac_page_draft.js" %}
	// fac_page_card and fac_page_index, the Pages gallery, inlined the same way; the card first,
	// since the gallery builds its cards with it.
	// {% include "frappe_assistant_core/assistant_core/page/fac_pages/fac_page_card.js" %}
	// {% include "frappe_assistant_core/assistant_core/page/fac_pages/fac_page_index.js" %}
	// fac_page_frappe, the frappe a Shared page's script gets, inlined the same way.
	// {% include "frappe_assistant_core/assistant_core/page/fac_pages/fac_page_frappe.js" %}

	frappe.pages["fac-pages"].on_page_load = function (wrapper) {
		const page = frappe.ui.make_app_page({
			parent: wrapper,
			title: __("FAC Page"),
			single_column: true,
		});
		wrapper.fac_page = { page, request: 0 };
	};

	// Fetch on every show, so an edited page is current when the user comes back to it.
	frappe.pages["fac-pages"].on_page_show = function (wrapper) {
		const state = wrapper.fac_page;
		const request = ++state.request;
		const slug = frappe.get_route()[1];

		// A later show may start another request; only the latest one may draw.
		const is_latest = () => request === state.request;

		if (!slug) {
			show_index(state.page, is_latest);
			return;
		}

		frappe.call({
			method: "frappe_assistant_core.api.fac_page.get_page",
			type: "GET",
			args: { slug },
			callback(r) {
				if (is_latest()) render(state.page, slug, r.message, is_latest);
			},
			error() {
				if (is_latest()) show_message(state.page, __("This page could not be shown."));
			},
		});
	};

	// The pages the user can open, for anyone a page is shared with, whether or not they can use
	// FAC Chat. The chat link shows only to those who can.
	function show_index(page, is_latest) {
		dispose_shown();
		clear_header_actions(page);
		page.set_title(__("Pages"));
		show_message(page, __("Loading…"));
		const pages = frappe.xcall("frappe_assistant_core.api.fac_page.list_pages", {}, "GET");
		// Groups are extra: if they cannot be listed, the pages still are.
		const groups = frappe
			.xcall("frappe_assistant_core.api.fac_page_group.list_groups", {}, "GET")
			.catch(() => []);
		Promise.all([pages, can_use_chat(), load_kit(), groups])
			.then(([list, can_chat, kit_css, group_list]) => {
				if (!is_latest()) return;
				const actions = gallery_actions(page, is_latest);
				if (can_chat) {
					page.set_primary_action(__("New page"), actions.new_page);
					page.set_secondary_action(__("Open in FAC Chat"), () => (window.location.href = "/copilot/pages"));
				}
				page.main.empty().append(
					fac_page_index({
						pages: list,
						groups: group_list || [],
						href: (name) => frappe.router.make_url(["fac-pages", name]),
						updated: (modified) => frappe.datetime.prettyDate(modified),
						kit_css,
						can_chat,
						actions,
					})
				);
			})
			.catch(() => {
				if (is_latest()) show_message(page, __("Your pages could not be listed."));
			});
	}

	// Whether the user may use FAC Chat; anything but a clear yes hides the ways into it.
	function can_use_chat() {
		return frappe
			.xcall("frappe_assistant_core.chat.api.settings.access.can_use_faco", {}, "GET")
			.then((access) => Boolean(access && access.can_use))
			.catch(() => false);
	}

	// A new chat with the prompt waiting in its composer and, given a page, that page beside it
	// (usePromptFromRoute).
	function chat_url(prompt, name) {
		return `/copilot/chat?prompt=${encodeURIComponent(prompt)}` + (name ? `&page=${encodeURIComponent(name)}` : "");
	}

	function clear_header_actions(page) {
		page.clear_primary_action();
		page.clear_secondary_action();
		page.clear_menu();
	}

	// FACO asks in a chat, so Edit and Share open one with the request waiting in its composer and
	// the page beside it (usePromptFromRoute). Rename and Delete go through frappe.client, so the
	// FAC Page controller and its permissions decide; the gallery only offers what they allow.
	function gallery_actions(page, is_latest) {
		const chat = (prompt, name) => (window.location.href = chat_url(prompt, name));
		const reload = () => is_latest() && show_index(page, is_latest);
		return {
			new_page: () => chat(`${__("Build me a page that")} `),
			edit: (p) => chat(`${__("Change my page “{0}” ({1}):", [p.title, p.name])} `, p.name),
			share: (p) => chat(__("Share my page “{0}” ({1}) with my team", [p.title, p.name]), p.name),
			rename: (p) =>
				frappe.prompt(
					{ fieldname: "title", fieldtype: "Data", label: __("Title"), reqd: 1, default: p.title },
					({ title }) =>
						frappe
							.xcall("frappe.client.set_value", { doctype: "FAC Page", name: p.name, fieldname: "title", value: title })
							.then(reload),
					__("Rename page"),
					__("Rename")
				),
			remove: (p) =>
				frappe.confirm(fac_page_delete_message(p.title), () =>
					frappe.xcall("frappe.client.delete", { doctype: "FAC Page", name: p.name }).then(reload)
				),
		};
	}

	function render(page, name, data, is_latest) {
		dispose_shown();
		clear_header_actions(page);
		page.set_title(data.title);
		// Only a page that says it is not a draft runs, so a response missing the flag fails closed.
		if (data.draft !== false) {
			render_draft(page, data, is_latest);
			return;
		}
		page.main.empty();
		if (data.draft === false) {
			page.set_secondary_action(__("Present"), () => present(page, data, is_latest));
			page.add_menu_item(__("Install as app"), () => window.open(fac_page_app_url(name), "_blank", "noopener"));
			offer_ask(page, name, data, is_latest);
		}
		// Only a page that says it is Shared runs in Desk itself; any other runs in the frame.
		if (data.visibility === "Shared") render_shared(page, data, is_latest);
		else render_personal(page, name, data, is_latest);
	}

	// Ask FACO opens a chat in a new tab with this page beside it, where FACO can look at the page
	// itself, so the question can be about what it shows. The Desk tab stays on the page.
	function offer_ask(page, name, data, is_latest) {
		can_use_chat().then((can_chat) => {
			if (!can_chat || !is_latest()) return;
			const prompt = `${__("About the page “{0}” ({1}):", [data.title, name])} `;
			page.set_primary_action(__("Ask FACO"), () => window.open(chat_url(prompt, name), "_blank", "noopener"));
		});
	}

	// A Shared page, published through the go-live card that showed its code.
	function render_shared(page, data, is_latest) {
		const script = data.script || "";
		// Only a script that names fac can draw a chart, so only such a page pays for the bundle.
		const ready = /\bfac\b/.test(script) ? load_script(CHARTS_URL, "charts") : Promise.resolve();
		ready.then(() => {
			if (!is_latest()) return;
			shown = make_fac();
			shown_data = data;
			const frame = document.createElement("div");
			frame.className = "fac-page-frame";
			frame.style.cssText = PAGE_FRAME_STYLE;
			const host = document.createElement("div");
			frame.append(host);
			page.main.empty().append(...access_notice(data), frame);
			// @import must lead the stylesheet; the page's own style follows so it can override the kit.
			const css = `@import url("${KIT_CSS_URL}");\n${data.style || ""}`;
			frappe.create_shadow_element(
				host,
				`<div class="fac-page-root">${data.html || ""}</div>`,
				css,
				with_page_globals(script, fac_page_theme_of(data))
			);
			// Also set here: a page whose script does not parse never runs the line that sets it.
			set_shadow_theme(fac_page_theme_of(data));
		});
	}

	// Who the page's roles cannot show all of it to; get_page sends it only to a System Manager.
	// Folded to one line, so a page shared with many roles still leads the screen.
	function access_notice(data) {
		const warnings = Array.isArray(data.access_warnings) ? data.access_warnings : [];
		if (!warnings.length) return [];
		const box = document.createElement("details");
		box.className = "alert alert-warning fac-page-access-notice";
		const lead = document.createElement("summary");
		lead.textContent = __("Some roles this page is shared with can't see all of it.");
		const list = document.createElement("ul");
		list.style.cssText = "margin: 8px 0 0;";
		for (const warning of warnings) {
			const item = document.createElement("li");
			item.textContent = warning;
			list.append(item);
		}
		box.append(lead, list);
		return [box];
	}

	// A personal page runs at once, in a frame with no login of its own: see pageFrameHost.js.
	function render_personal(page, name, data, is_latest) {
		Promise.all([load_script(FRAME_HOST_URL, "frame host"), load_kit()]).then(([, kit_css]) => {
			if (!is_latest()) return;
			const host = window.fac_page_frame_host;
			if (!host) {
				show_message(page, __("This page could not be shown."));
				return;
			}
			const prompts = document.createElement("div");
			prompts.className = "fac-page-write-prompts";
			const box = document.createElement("div");
			box.className = "fac-page-frame";
			box.style.cssText = PAGE_FRAME_STYLE;
			shown_data = data;
			shown_frame = host.createPageFrame({
				page: data,
				kitCss: kit_css,
				theme: fac_page_theme_of(data),
				user: frappe.session.user,
				version: window._version_number || "",
				pageName: name,
				transport: host.fetchTransport(() => frappe.csrf_token),
				askUser: (request) => ask_user(prompts, request),
				onHeight: (height) => (shown_frame.element.style.height = `${Math.max(height, 200)}px`),
				onPresentKey: (key) => presenting && presenting.key(key),
			});
			shown_frame.element.style.cssText = "display:block;width:100%;height:480px;border:0;";
			box.append(shown_frame.element);
			page.main.empty().append(prompts, box);
		});
	}

	// One call at a time, in plain words; everything shown quotes the page, so it is text only.
	// Calls still waiting when the user moves on are refused. Resolves "once", "page" or false.
	let prompt_chain = Promise.resolve();
	let open_prompts = [];
	let waiting_prompts = 0;
	// How long the allow buttons stay off after a prompt appears, so a click aimed at the page
	// cannot land on one.
	const ARM_DELAY_MS = 700;
	const PREVIEW = 160;

	function ask_user(prompts, request) {
		waiting_prompts++;
		const answer = prompt_chain.then(() => show_prompt(prompts, request));
		prompt_chain = answer.catch(() => {});
		return answer.finally(() => waiting_prompts--);
	}

	function text_node(tag, text, css) {
		const el = document.createElement(tag);
		el.textContent = text;
		if (css) el.style.cssText = css;
		return el;
	}

	// A value in full on request, never cut silently.
	function long_text(text) {
		const span = text_node("span", text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text);
		if (text.length <= PREVIEW) return span;
		const toggle = make_button(__("Show all"), "btn btn-link btn-xs fac-page-write-more");
		toggle.addEventListener("click", () => {
			const open = toggle.textContent === __("Show all");
			span.textContent = open ? text : `${text.slice(0, PREVIEW)}…`;
			toggle.textContent = open ? __("Show less") : __("Show all");
		});
		const wrap = document.createElement("span");
		wrap.append(span, toggle);
		return wrap;
	}

	function field_value(field) {
		const value = document.createElement("dd");
		value.style.cssText = "margin:0;overflow-wrap:anywhere;white-space:pre-wrap;";
		const flag = "font-weight:600;color:var(--red-600);";
		if (field.status === "blanked") {
			value.append(text_node("span", __("will be cleared"), flag));
			if (field.before) value.append(" (", __("now"), " ", long_text(field.before), ")");
		} else if (field.status === "emptied") {
			value.append(text_node("span", __("all {0} rows will be removed", [field.beforeRows]), flag));
		} else if (field.rows) {
			if (field.beforeRows !== undefined) value.append(__("{0} rows now", [field.beforeRows]), " → ");
			const list = document.createElement("ol");
			list.style.cssText = "margin:0;padding-left:18px;";
			for (const row of field.rows) {
				list.append(text_node("li", row.map((cell) => `${cell.name}: ${cell.value}`).join("  ·  ")));
			}
			value.append(field.rows.length ? list : __("no rows"));
		} else {
			if (field.status === "changed" && field.before !== undefined) value.append(long_text(field.before), " → ");
			value.append(long_text(field.value));
		}
		return value;
	}

	function show_prompt(prompts, request) {
		return new Promise((resolve) => {
			if (!prompts.isConnected) return resolve(false);
			// Pinned over the page, so the page under it never moves and is never scrolled.
			const bar = document.createElement("div");
			bar.className = "fac-page-write-prompt";
			bar.setAttribute("role", "alertdialog");
			bar.style.cssText =
				"position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:1050;width:min(720px,calc(100vw - 32px));" +
				"max-height:70vh;display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:var(--border-radius-lg);" +
				"background:var(--card-bg);border:1px solid var(--yellow-300);box-shadow:var(--shadow-lg);";
			const head = text_node("div", "", "display:flex;gap:10px;align-items:flex-start;");
			const message = text_node("div", request.message, "flex:1;");
			message.className = "fac-page-write-message";
			head.append(message);
			if (waiting_prompts > 1) {
				const count = text_node("span", __("{0} of {1}", [1, waiting_prompts]), "flex:none;");
				count.className = "text-muted small fac-page-write-count";
				head.append(count);
			}
			bar.append(head);
			if (request.hiddenChars) {
				const warning = text_node("div", __("This request contained hidden characters, which are left out below."));
				warning.className = "text-danger small fac-page-write-hidden";
				bar.append(warning);
			}
			if (request.fields.length) {
				const fields = document.createElement("dl");
				fields.className = "fac-page-write-fields small";
				fields.style.cssText =
					"display:grid;grid-template-columns:max-content 1fr;gap:3px 12px;margin:0;padding:8px 10px;" +
					"overflow:auto;min-height:0;background:var(--subtle-fg);border-radius:var(--border-radius-md);";
				for (const field of request.fields) {
					fields.append(text_node("dt", field.name, "font-weight:normal;color:var(--text-muted);"), field_value(field));
				}
				bar.append(fields);
			}
			if (request.note) bar.append(text_node("div", request.note, "font-size:12px;color:var(--text-muted);"));
			const deny = make_button(__("Don't allow"), "btn btn-default btn-xs fac-page-write-deny");
			const allow = make_button(
				request.trustable ? __("Allow once") : __("Allow"),
				"btn btn-primary btn-xs fac-page-write-allow"
			);
			const decide = (answer) => {
				clearTimeout(arm);
				bar.remove();
				open_prompts = open_prompts.filter((open) => open !== decide);
				resolve(answer);
			};
			open_prompts.push(decide);
			deny.addEventListener("click", () => decide(false));
			allow.addEventListener("click", () => decide("once"));
			const buttons = text_node("div", "", "display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;");
			buttons.append(deny);
			const allowing = [allow];
			if (request.trustable) {
				const trust = make_button(__("Allow for this page"), "btn btn-default btn-xs fac-page-write-trust");
				trust.addEventListener("click", () => decide("page"));
				buttons.append(trust);
				allowing.push(trust);
			}
			buttons.append(allow);
			allowing.forEach((button) => (button.disabled = true));
			const arm = setTimeout(() => allowing.forEach((button) => (button.disabled = false)), ARM_DELAY_MS);
			bar.append(buttons);
			prompts.append(bar);
		});
	}

	// Present mode (pagePresent.js, in the charts bundle): a shared page's sections are switched in
	// its shadow root here; a personal page switches its own inside its frame. `presenting` is a
	// start token until the controls are up, then their handle, so a second press, a stop or a move
	// away while starting never leaves a second presentation or a stray key listener behind.
	let presenting = null;
	function present(page, data, is_latest) {
		if (presenting) return;
		const token = {};
		presenting = token;
		const give_up = () => {
			if (presenting === token) presenting = null;
		};
		load_script(CHARTS_URL, "charts").then(() => {
			const bundle = window.fac_page_charts;
			const box = page.main.find(".fac-page-frame").get(0);
			// create_shadow_element puts the shadow root on a custom element inside the box.
			const shadow_host = box && [...box.querySelectorAll("*")].find((el) => el.shadowRoot);
			if (presenting !== token || !is_latest() || !bundle || !box) return give_up();
			if (data.visibility === "Shared" && !shadow_host) return give_up();
			const deck =
				data.visibility === "Shared" ? bundle.makePresenter(shadow_host.shadowRoot) : bundle.remoteDeck(shown_frame);
			let handle = null;
			bundle
				.mountPresentControls({
					container: box,
					deck,
					theme: () => fac_page_theme_of(data),
					onExit: () => {
						if (presenting === handle || presenting === token) presenting = null;
					},
				})
				.then((started) => {
					handle = started;
					if (presenting !== token || !is_latest() || !started.active) {
						started.stop();
						return give_up();
					}
					presenting = started;
				})
				.catch(() => {
					give_up();
					frappe.show_alert({ message: __("This page could not be presented."), indicator: "orange" });
				});
		});
	}

	function stop_presenting() {
		if (presenting && presenting.stop) presenting.stop();
		presenting = null;
	}

	// Leaving fac-pages for another Desk page stops presenting, so its keys are Desk's again.
	frappe.pages["fac-pages"].on_page_hide = stop_presenting;

	function set_shadow_theme(theme) {
		document.querySelectorAll(".fac-page-frame *").forEach((el) => {
			if (el.shadowRoot) el.setAttribute("data-theme", theme);
		});
	}

	// Desk's theme changed: the page shown follows it, unless it sets its own colours, and a draft or
	// a preview that follows it, which runs nothing, is redrawn in it.
	new MutationObserver(() => {
		if (shown_data) {
			set_shadow_theme(fac_page_theme_of(shown_data));
			if (shown_frame && shown_frame.setTheme) shown_frame.setTheme(fac_page_theme_of(shown_data));
		}
		const theme = fac_page_theme();
		document.querySelectorAll("iframe[data-fac-follows-theme]").forEach((frame) => {
			frame.srcdoc = frame.srcdoc.replace(/^<!doctype html><html data-theme="\w+">/, `<!doctype html><html data-theme="${theme}">`);
		});
	}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

	function dispose_shown() {
		stop_presenting();
		dispose_shown_charts();
		open_prompts.forEach((decide) => decide(false));
		prompt_chain = Promise.resolve();
		if (shown_frame) shown_frame.dispose();
		shown_frame = null;
		shown_data = null;
	}

	function load_kit() {
		return fetch(KIT_CSS_URL)
			.then((r) => (r.ok ? r.text() : ""))
			.catch(() => "");
	}

	// Once per Desk session each. frappe.require cannot take the ?v= URL (it reads the extension
	// after the "?"), so a plain script tag loads it. A failed load is retried on the next show; the
	// page still renders, and a script that calls fac.chart fails as it would in the chat panel.
	const loaded = {};
	function load_script(url, key) {
		if (!loaded[key]) {
			loaded[key] = new Promise((resolve) => {
				const script = document.createElement("script");
				script.src = url;
				script.onload = resolve;
				script.onerror = () => {
					loaded[key] = null;
					resolve();
				};
				document.head.appendChild(script);
			});
		}
		return loaded[key];
	}

	// fac.chart and fac.report as the chat panel offers them, recording each chart so the next render
	// disposes it.
	function make_fac() {
		const handles = [];
		const fac = {
			chart(el, option) {
				const bundle = window.fac_page_charts;
				if (!bundle) throw new Error(__("Charts could not be loaded"));
				const handle = bundle.chart(el, option);
				handles.push(handle);
				// A chart drawn after the user moved on belongs to a page no longer shown.
				if (!shown || shown.fac !== fac) dispose();
				return handle;
			},
			report(name, filters) {
				const bundle = window.fac_page_charts;
				if (!bundle) throw new Error(__("Reports could not be loaded"));
				return bundle.report(frappe, name, filters);
			},
		};
		// The page tools, from the same bundle; loaded before the script runs (render_shared). They
		// send their calls with fetch, so a refused save opens no Desk dialog over the page.
		const bundle = window.fac_page_charts;
		if (bundle && bundle.deskBlocks) Object.assign(fac, bundle.deskBlocks(frappe, () => frappe.csrf_token));
		const dispose = () => handles.splice(0).forEach((handle) => handle.dispose());
		return { fac, dispose };
	}

	function dispose_shown_charts() {
		if (shown) shown.dispose();
		shown = null;
	}

	// create_shadow_element runs the script as a global <script>, which sees no variable of ours,
	// so the fac and frappe it gets are read from this Desk page's frappe.pages entry when it
	// starts. The chat panel runs it as new Function("root_element", "frappe", "__", "fac", script),
	// so here it runs as a function of fac and frappe as well: the same scoping, no global named
	// fac, and a frappe.format that returns text as the panel's does (fac_page_frappe.js).
	// Models often write `await` at a script's top level, which only an async function's body
	// allows; such a script runs as one, as in the chat (pageScript.js). Any other runs as before.
	function awaits_at_top_level(script) {
		const params = ["root_element", "frappe", "__", "fac"];
		try {
			new Function(...params, script);
			return false;
		} catch (error) {
			if (!(error instanceof SyntaxError)) return false;
			try {
				new (Object.getPrototypeOf(async function () {}).constructor)(...params, script);
				return true;
			} catch {
				return false;
			}
		}
	}

	function with_page_globals(script, theme) {
		const entry = frappe.pages["fac-pages"];
		entry.fac = shown.fac;
		entry.page_frappe = entry.page_frappe || fac_page_frappe(frappe);
		// The kit's dark tokens key on the shadow host, so it carries Desk's theme before the page's
		// script runs; a chart the script draws reads it.
		return (
			`root_element.host.setAttribute("data-theme", ${JSON.stringify(theme === "dark" ? "dark" : "light")});\n` +
			`(${awaits_at_top_level(script) ? "async " : ""}function (fac, frappe) {\n${script}\n})` +
			`(frappe.pages["fac-pages"].fac, frappe.pages["fac-pages"].page_frappe);`
		);
	}

	// The sandboxed frame cannot load the kit itself (its CSP allows no fetches), so it is inlined.
	function render_draft(page, data, is_latest) {
		// Clear now, so the previous page does not stay on screen while the kit loads.
		page.main.empty();
		load_kit().then((kit_css) => {
			if (!is_latest()) return;
			page.main
				.empty()
				.append(
					$('<p class="text-muted"></p>').text(__("Draft. Scripts run once the page is published.")),
					fac_page_mark_follows_theme(
						fac_page_draft_frame({ html: data.html, style: data.style, kit_css, theme: fac_page_theme_of(data) }),
						data
					)
				);
		});
	}

	function make_button(label, class_name) {
		const button = document.createElement("button");
		button.type = "button";
		button.className = class_name;
		button.textContent = label;
		return button;
	}

	function show_message(page, message) {
		page.main.empty().append($('<p class="text-muted"></p>').text(message));
	}
})();
