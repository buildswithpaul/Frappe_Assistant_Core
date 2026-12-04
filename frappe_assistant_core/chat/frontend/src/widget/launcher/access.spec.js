import { afterEach, describe, expect, it, vi } from "vitest";
import { getSiteLogo, setSiteLogo } from "@/utils/siteLogo";

const call = vi.fn();
vi.mock("../host/index.js", () => ({ getHost: () => ({ call }) }));

import { checkAccess } from "./access.js";

afterEach(() => {
	call.mockReset();
	setSiteLogo(undefined);
});

describe("checkAccess and the site logo", () => {
	it("hands the gate's site_logo to the shared module, even when the widget is hidden", async () => {
		call.mockResolvedValue({ message: { show_widget: false, can_use: false, site_logo: "https://erp.example.com/l.png" } });
		await checkAccess();
		expect(getSiteLogo()).toBe("https://erp.example.com/l.png");
	});

	it("leaves no logo when the call fails", async () => {
		call.mockRejectedValue(new Error("offline"));
		const access = await checkAccess();
		expect(access.can_use).toBe(false);
		expect(getSiteLogo()).toBeNull();
	});
});
