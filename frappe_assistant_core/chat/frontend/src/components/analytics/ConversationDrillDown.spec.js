import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import ConversationDrillDown from "./ConversationDrillDown.vue";

const total = (total_credits) =>
	mount(ConversationDrillDown, { props: { conversation: { title: "Stock check", total_credits } } })
		.get('[data-test="conversation-total"]')
		.text();

// The list and the person panel count only the messages in the shown period; this view does not.
describe("ConversationDrillDown total", () => {
	it("says it covers the whole conversation", () => {
		expect(total(1234.4)).toBe("1,234 credits in the whole conversation");
		expect(total(0)).toBe("0 credits in the whole conversation");
	});

	it("is singular only when it reads as 1", () => {
		expect(total(1)).toBe("1 credit in the whole conversation");
		expect(total(1.4)).toBe("1 credit in the whole conversation");
		// Under one credit the figure keeps its decimals.
		expect(total(0.6)).toBe("0.60 credits in the whole conversation");
	});
});
