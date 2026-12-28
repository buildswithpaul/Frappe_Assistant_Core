import { mount } from "@vue/test-utils";
import { createPinia, setActivePinia } from "pinia";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChatStore } from "@/stores/chatStore";
import MessageBlockRenderer from "./MessageBlockRenderer.vue";
import ProcessingIndicator from "./ProcessingIndicator.vue";

const tool = (over) => ({ type: "tool_call", tool_name: "list_documents", input: { doctype: "Item" }, status: "success", ...over });
const file = { file_name: "quote.pdf", file_url: "/files/quote.pdf" };
// The bubble sendMessage pushes for a message it sends.
const sentBubble = (files) => ({ role: "user", content: "hi", files: files.map((f) => ({ name: f.file_name, url: f.file_url })) });

describe("ProcessingIndicator", () => {
	let pinia;

	beforeEach(() => {
		vi.useFakeTimers();
		pinia = createPinia();
		setActivePinia(pinia);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	const render = (props = {}) => mount(ProcessingIndicator, { props: { blocks: [], ...props }, global: { plugins: [pinia] } });

	it("shows seconds from three and one tip from ten, and starts over when the line changes", async () => {
		const wrapper = render();
		expect(wrapper.text()).toBe("Reading your question");
		await vi.advanceTimersByTimeAsync(2000);
		expect(wrapper.find(".processing-seconds").exists()).toBe(false);
		await vi.advanceTimersByTimeAsync(1000);
		expect(wrapper.text()).toContain("3s");
		await vi.advanceTimersByTimeAsync(6000);
		expect(wrapper.find(".processing-tip").exists()).toBe(false);
		await vi.advanceTimersByTimeAsync(1000);
		const tip = wrapper.find(".processing-tip").text();
		await vi.advanceTimersByTimeAsync(20000);
		expect(wrapper.find(".processing-tip").text()).toBe(tip);
		await wrapper.setProps({ blocks: [tool()] });
		expect(wrapper.text()).toBe("Working through the results");
	});

	it("keeps the tip it chose when the blocks change under the same line", async () => {
		const wrapper = render({ blocks: [tool({ tool_name: "run_script" })] });
		await vi.advanceTimersByTimeAsync(10000);
		const tip = wrapper.find(".processing-tip").text();
		// A lookup arrives under the same line, which would now offer the PDF tip.
		await wrapper.setProps({ blocks: [tool({ tool_name: "run_script" }), tool()] });
		await vi.advanceTimersByTimeAsync(1000);
		expect(wrapper.find(".processing-tip").text()).toBe(tip);
	});

	it("leaves the keyboard tip out on a touch screen", async () => {
		// Picks the second tip, which is the keyboard one where there is a keyboard.
		vi.spyOn(Math, "random").mockReturnValue(0.015);
		// A phone or tablet reports a coarse pointer.
		vi.stubGlobal("matchMedia", (query) => ({ matches: query === "(pointer: coarse)" }));
		const wrapper = render();
		await vi.advanceTimersByTimeAsync(10000);
		expect(wrapper.find(".processing-tip").text()).toBe("Use Stop to cancel a long request.");
	});

	it("reads out the line but not the seconds", async () => {
		const wrapper = render();
		await vi.advanceTimersByTimeAsync(3000);
		expect(wrapper.find('[aria-live="polite"]').text()).toBe("Reading your question");
		expect(wrapper.find(".processing-seconds").attributes("aria-hidden")).toBe("true");
	});

	it("keeps only an empty live region while hidden, and starts over when shown again", async () => {
		const wrapper = render();
		await vi.advanceTimersByTimeAsync(10000);
		expect(wrapper.find('[aria-live="polite"] .is-active').exists()).toBe(true);
		await wrapper.setProps({ visible: false });
		expect(wrapper.find('[aria-live="polite"]').exists()).toBe(true);
		expect(wrapper.text()).toBe("");
		expect(wrapper.find(".is-active").exists()).toBe(false);
		expect(wrapper.classes()).not.toContain("processing-indicator");
		await vi.advanceTimersByTimeAsync(10000);
		await wrapper.setProps({ visible: true });
		expect(wrapper.text()).toBe("Reading your question");
	});

	it("counts the files of the message that was sent", () => {
		useChatStore().messages = [sentBubble([file])];
		expect(render().text()).toBe("Reading your question and your file");
	});

	it("ignores a message still queued behind the turn", async () => {
		const chatStore = useChatStore();
		chatStore.messages = [sentBubble([])];
		// A send during a turn queues the message as its own bubble.
		chatStore.isStreaming = true;
		await chatStore.sendMessage("and this one", [file]);
		expect(chatStore.messages.at(-1)).toMatchObject({ queued: true, files: [{ name: "quote.pdf" }] });
		expect(render().text()).toBe("Reading your question");
	});

	it("stays mounted, empty, while the answer is being written", () => {
		const wrapper = mount(MessageBlockRenderer, {
			props: { blocks: [{ id: "b1", type: "text", content: "Here" }], messageIndex: 0, isStreaming: true },
			global: { plugins: [pinia] },
		});
		const region = wrapper.find('[aria-live="polite"]');
		expect(region.exists()).toBe(true);
		expect(region.text()).toBe("");
	});
});
