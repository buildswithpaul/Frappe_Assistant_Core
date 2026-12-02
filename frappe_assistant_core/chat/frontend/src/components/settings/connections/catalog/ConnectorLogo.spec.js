import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";

import ConnectorLogo from "./ConnectorLogo.vue";

const APP = "https://ar.example/files/gmail.svg";
const CONNECTOR = "https://ar.example/files/google-workspace.svg";
const src = (w) => w.find("img").attributes("src");

describe("ConnectorLogo", () => {
	it("without a fallback, a failed logo shows the letter", async () => {
		const w = mount(ConnectorLogo, { props: { icon: APP, title: "gmail" } });
		await w.find("img").trigger("error");
		expect(w.find('[data-test="logo-letter"]').text()).toBe("G");
	});

	it("a new logo after a failure is tried again", async () => {
		const w = mount(ConnectorLogo, { props: { icon: APP, fallbackIcon: CONNECTOR, title: "Gmail" } });
		await w.find("img").trigger("error");
		await w.find("img").trigger("error");
		expect(w.find("img").exists()).toBe(false);

		await w.setProps({ fallbackIcon: "https://ar.example/files/workspace-2.svg" });
		expect(src(w)).toBe(APP);

		await w.find("img").trigger("error");
		await w.setProps({ icon: "https://ar.example/files/gmail-2.svg" });
		expect(src(w)).toBe("https://ar.example/files/gmail-2.svg");
	});
});
