import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Redmine #35466. jsdom injects no scoped CSS and evaluates no media queries, so these guards
// read each component's phone and touch rules, as MessageBubble.phone.spec does.
const here = dirname(fileURLToPath(import.meta.url));
const style = (file) => {
	const sfc = readFileSync(join(here, "..", file), "utf8");
	return sfc.slice(sfc.indexOf("<style"));
};
// Every block for the query, joined: a component can hold more than one.
const block = (css, query) =>
	css
		.split(`@media ${query}`)
		.slice(1)
		.map((rest) => rest.match(/\{([\s\S]*?)\n\}/)?.[1] || "")
		.join("\n");
const rule = (css, selector) => {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return css.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] || "";
};

describe("touch targets", () => {
	it("gives a chat's options button 44px on a touch screen", () => {
		const touch = block(style("ChatRow.vue"), "(hover: none)");
		expect(rule(touch, ".row-menu")).toMatch(/width:\s*44px/);
		expect(rule(touch, ".row-menu")).toMatch(/height:\s*44px/);
	});

	it("gives the new-project button 44px on a touch screen", () => {
		const touch = block(style("ProjectsSection.vue"), "(hover: none)");
		expect(rule(touch, ".add-btn")).toMatch(/height:\s*44px/);
	});
});

describe("the menu on a phone", () => {
	const phone = block(style("NavigationSidebar.vue"), "(max-width: 640px)");

	it("lays the rail along the bottom so chat titles get the full width", () => {
		expect(rule(phone, ".navigation-sidebar.has-panel")).toMatch(/flex-direction:\s*column-reverse/);
		expect(rule(phone, ".navigation-sidebar.has-panel :deep(.nav-rail)")).toMatch(/flex-direction:\s*row/);
		expect(rule(phone, ".navigation-sidebar.has-panel :deep(.rail-item)")).toMatch(/height:\s*44px/);
	});

	it("opens the account menu upwards from the bottom row", () => {
		expect(rule(phone, ".navigation-sidebar.has-panel :deep(.user-dropdown-menu)")).toMatch(/bottom:\s*calc\(100%/);
	});
});

describe("the chat header on a phone", () => {
	it("leaves help to the account menu", () => {
		expect(rule(block(style("TopBar.vue"), "(max-width: 640px)"), ".help-btn")).toMatch(/display:\s*none/);
	});
});
