// ApprovalCard loads its preview body lazily. A chunk that fails to load (a deploy replaced it while
// the chat was open) must leave the card readable and decidable: it falls back to the field list.
import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/api/client", () => ({ api: { records: { preview: vi.fn() }, tools: {} } }));
vi.mock("@/components/chat/interactions/preview/ApprovalPreview.vue", () => {
	throw new Error("Failed to fetch dynamically imported module");
});

import ApprovalCard from "./ApprovalCard.vue";
import { appBlock } from "./preview/previews.testdata";

describe("ApprovalCard when its preview chunk fails to load", () => {
	it("shows the call's fields instead, and Approve works", async () => {
		vi.spyOn(console, "warn").mockImplementation(() => {});
		vi.spyOn(console, "error").mockImplementation(() => {});
		const wrapper = mount(ApprovalCard, { props: { block: appBlock("Gmail", "trash_thread", { threadId: "1a23a0ab2988e1e1" }) } });
		await flushPromises();
		await vi.dynamicImportSettled();
		await flushPromises();
		expect(wrapper.find(".approval-details").text()).toContain("1a23a0ab2988e1e1");
		const approve = wrapper.find(".ql-btn-approve");
		expect(approve.attributes("disabled")).toBeUndefined();
		await approve.trigger("click");
		expect(wrapper.emitted("approve")).toHaveLength(1);
	});
});
