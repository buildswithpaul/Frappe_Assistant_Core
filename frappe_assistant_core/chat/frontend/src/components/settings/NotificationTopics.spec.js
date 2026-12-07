import { flushPromises, mount } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { status, topics, showError } = vi.hoisted(() => ({
	status: vi.fn(),
	topics: vi.fn(),
	showError: vi.fn(),
}));
vi.mock("@/api/client", () => ({ api: { push: { status, topics } } }));
vi.mock("@/composables/useToast", () => ({ useToast: () => ({ showError }) }));

import NotificationTopics from "./NotificationTopics.vue";

const STATUS = { cloud: true, billing: true, news: false, show_billing: true };

async function mountTopics({ deviceOn = true, ...override } = {}) {
	status.mockResolvedValue({ ...STATUS, ...override });
	const wrapper = mount(NotificationTopics, { props: { deviceOn } });
	await flushPromises();
	return wrapper;
}

describe("NotificationTopics", () => {
	beforeEach(() => {
		status.mockReset();
		topics.mockReset().mockImplementation(async (patch) => ({ ...STATUS, ...patch }));
		showError.mockReset();
	});

	it("shows both switches for an admin on a registered site with this device on", async () => {
		const w = await mountTopics();
		expect(w.text()).toContain("Billing alerts");
		expect(w.text()).toContain("News and offers");
	});

	it("is hidden when the site is not registered with FAC Cloud", async () => {
		const w = await mountTopics({ cloud: false });
		expect(w.find("[data-test='push-topics']").exists()).toBe(false);
	});

	it("is hidden while this device has notifications off", async () => {
		const w = await mountTopics({ deviceOn: false });
		expect(w.find("[data-test='push-topics']").exists()).toBe(false);
	});

	it("offers billing alerts only to admins", async () => {
		const w = await mountTopics({ show_billing: false });
		expect(w.text()).not.toContain("Billing alerts");
		expect(w.text()).toContain("News and offers");
	});

	it("saves just the switch that was toggled", async () => {
		const w = await mountTopics();
		await w.find("[data-test='topic-news']").setValue(true);
		expect(topics).toHaveBeenLastCalledWith({ news: true });
		await w.find("[data-test='topic-billing']").setValue(false);
		expect(topics).toHaveBeenLastCalledWith({ billing: false });
	});

	it("puts the switch back and says so when saving fails", async () => {
		topics.mockRejectedValue(new Error("nope"));
		const w = await mountTopics();
		await w.find("[data-test='topic-news']").setValue(true);
		await flushPromises();
		expect(w.find("[data-test='topic-news']").element.checked).toBe(false);
		expect(showError).toHaveBeenCalled();
	});
});
