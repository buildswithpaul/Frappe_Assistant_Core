import { afterEach, describe, expect, it } from "vitest";
import { getSiteLogo, setSiteLogo } from "./siteLogo";

afterEach(() => {
	setSiteLogo(undefined);
	delete window.site_logo;
});

describe("siteLogo", () => {
	it("is null when neither the boot nor the access gate gave one", () => {
		expect(getSiteLogo()).toBeNull();
	});

	it("reads the SPA's boot global", () => {
		window.site_logo = "https://erp.example.com/files/logo.png";
		expect(getSiteLogo()).toBe("https://erp.example.com/files/logo.png");
	});

	it("prefers what the widget's access gate set", () => {
		window.site_logo = "https://erp.example.com/boot.png";
		setSiteLogo("https://erp.example.com/gate.png");
		expect(getSiteLogo()).toBe("https://erp.example.com/gate.png");
	});

	it("treats a blank or missing gate value as no logo", () => {
		setSiteLogo("");
		expect(getSiteLogo()).toBeNull();
	});

	it("falls back to the boot global once the gate's value is cleared", () => {
		window.site_logo = "https://erp.example.com/boot.png";
		setSiteLogo("https://erp.example.com/gate.png");
		setSiteLogo(undefined);
		expect(getSiteLogo()).toBe("https://erp.example.com/boot.png");
	});
});
