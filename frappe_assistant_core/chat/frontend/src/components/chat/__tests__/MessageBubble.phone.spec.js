import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Redmine #35461: turns on a phone. jsdom injects no scoped CSS and evaluates no media
// queries, so the guard reads the component's phone rules, as MessageTables.styles.spec does.
const __dirname = dirname(fileURLToPath(import.meta.url));
const sfc = readFileSync(join(__dirname, "../MessageBubble.vue"), "utf8");
const phone = sfc.slice(sfc.indexOf("<style")).match(/@media \(max-width: 640px\)\s*\{([\s\S]*?)\n\}/)?.[1] || "";

function bodyOf(selector) {
	const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	return phone.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] || "";
}

describe("turns on a phone", () => {
	it("drops the avatar rail", () => {
		expect(bodyOf(".ql-turn-avatar")).toMatch(/display:\s*none/);
	});

	it("puts the user's turn in a bubble on the right", () => {
		expect(bodyOf(".ql-turn-user .ql-turn-content")).toMatch(/align-items:\s*flex-end/);
		const bubble = bodyOf(".ql-turn-user .ql-turn-content :deep(.message-blocks)");
		expect(bubble).toMatch(/background:/);
		expect(bubble).toMatch(/max-width:\s*85%/);
	});

	it("hides the user's label from sight only, so screen readers still hear it", () => {
		const label = bodyOf(".ql-turn-user .ql-turn-label");
		expect(label).toMatch(/clip-path/);
		expect(label).not.toMatch(/display:\s*none/);
	});

	it("leaves FACO's turns full width with their label", () => {
		expect(phone).not.toMatch(/\.ql-turn-assistant/);
		expect(phone).not.toMatch(/ql-turn-label-faco/);
	});
});
