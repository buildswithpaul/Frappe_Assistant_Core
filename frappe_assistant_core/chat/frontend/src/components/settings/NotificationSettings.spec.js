import { flushPromises, mount } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { ref } from "vue";

vi.mock("@/composables/usePushNotifications", () => ({
	usePushNotifications: () => ({
		support: ref("supported"),
		enabled: ref(false),
		busy: ref(false),
		problem: ref(""),
		refresh: vi.fn(),
		enable: vi.fn(),
		disable: vi.fn(),
	}),
}));
vi.mock("./NotificationTopics.vue", () => ({ default: { template: "<div data-test='topics' />" } }));

import NotificationSettings from "./NotificationSettings.vue";

describe("NotificationSettings", () => {
	it("labels the device switch 'Notifications on this device'", async () => {
		const w = mount(NotificationSettings);
		await flushPromises();
		expect(w.find("label[for='push-toggle']").text()).toBe("Notifications on this device");
		expect(w.find("[data-test='topics']").exists()).toBe(true);
	});
});
