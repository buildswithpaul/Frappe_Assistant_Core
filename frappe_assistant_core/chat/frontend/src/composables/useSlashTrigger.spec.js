import { describe, expect, it } from "vitest";
import { ref } from "vue";
import { useSlashTrigger } from "./useSlashTrigger";

function trigger(text) {
	const message = ref(text);
	return { message, ...useSlashTrigger(message) };
}

describe("useSlashTrigger", () => {
	it("stays closed for an empty draft", () => {
		const { slashOpen, slashQuery } = trigger("");
		expect(slashOpen.value).toBe(false);
		expect(slashQuery.value).toBe("");
	});

	it("opens on a leading slash with an empty query", () => {
		const { slashOpen, slashQuery } = trigger("/");
		expect(slashOpen.value).toBe(true);
		expect(slashQuery.value).toBe("");
	});

	it("passes the text after the slash as the query", () => {
		const { slashOpen, slashQuery } = trigger("/review");
		expect(slashOpen.value).toBe(true);
		expect(slashQuery.value).toBe("review");
	});

	it("closes once the query holds whitespace", () => {
		const { message, slashOpen } = trigger("/review");
		message.value = "/review the PR";
		expect(slashOpen.value).toBe(false);
		message.value = "/review\n";
		expect(slashOpen.value).toBe(false);
	});

	it("does not fire on a slash after other text", () => {
		expect(trigger("tell me about /api").slashOpen.value).toBe(false);
		expect(trigger("and/or").slashOpen.value).toBe(false);
	});

	it("does not fire on a slash after a newline: the draft must start with it", () => {
		expect(trigger("hello\n/review").slashOpen.value).toBe(false);
	});

	it("follows the draft as it changes", () => {
		const { message, slashOpen, slashQuery } = trigger("");
		message.value = "/sa";
		expect(slashOpen.value).toBe(true);
		expect(slashQuery.value).toBe("sa");
		message.value = "";
		expect(slashOpen.value).toBe(false);
	});
});
