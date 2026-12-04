// @vitest-environment node
import { describe, expect, it } from "vitest";

import pageAppConfig from "../../vite.pageapp.config.js";
import spaConfig from "../../vite.config.js";
import widgetConfig from "../../vite.widget.config.js";

// PageFrame loads public/js/fac_page_frame.js?v=<build id>. /assets is cached for a year, so a build
// that renders PageFrame without an id keeps the browser's old frame runtime after an upgrade.
describe("builds that render a personal page's frame", () => {
	it.each([
		["the chat", spaConfig],
		["the installed page app", pageAppConfig],
		["the Desk widget", widgetConfig],
	])("%s stamps its build id", (_name, config) => {
		expect(JSON.parse(config.define?.__FAC_BUILD_ID__ ?? '""')).not.toBe("");
	});
});
