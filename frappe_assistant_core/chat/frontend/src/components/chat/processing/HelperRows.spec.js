import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import HelperRows from "./HelperRows.vue";
import { ensureHljs } from "@/utils/markdown.js";

// The shape helperRows returns.
const row = (status, extra) => ({
	id: "t-1",
	taskId: "t-1",
	title: "Invoices",
	status,
	note: "",
	durationMs: null,
	findings: "",
	...extra,
});
const mountRows = (rows, props = {}) => mount(HelperRows, { props: { rows, streaming: false, ...props } });

const CHECKMARK = "M5 13l4 4L19 7";
const hasCheckmark = (wrapper) => wrapper.html().includes(CHECKMARK);

describe("HelperRows activity line", () => {
	it("shows the live activity of a running helper", async () => {
		// A second plan reused t-2: the label is keyed by the task id, not the row's own.
		const running = row("running", { id: "t-2#2", taskId: "t-2" });
		const w = mountRows([running], {
			activity: { "t-2": "Reading Sales Order list…" },
			streaming: true,
		});
		expect(w.get(".shimmer-text.is-active").text()).toBe("Reading Sales Order list…");
		expect(w.find(".chip-spinner").exists()).toBe(true);

		// Not streaming: the turn waits on the person.
		await w.setProps({ streaming: false });
		expect(w.get(".shimmer-text").text()).toBe("Reading Sales Order list…");
		expect(w.find(".shimmer-text.is-active").exists()).toBe(false);
		expect(w.find(".chip-running svg").exists()).toBe(true);
		expect(w.find(".chip-spinner").exists()).toBe(false);
	});

	it("falls back to Working… and says Waiting to start for a queued row", () => {
		const w = mountRows([row("running"), row("queued", { id: "t-2", taskId: "t-2" })], {
			streaming: true,
		});
		const notes = w.findAll(".helper-note").map((n) => n.text());
		expect(notes).toEqual(["Working…", "Waiting to start"]);
		expect(w.findAll(".shimmer-text.is-active")).toHaveLength(1);
	});

	it("shows the failure note", () => {
		const notes = mountRows([
			row("failed", { id: "a", note: "Timed out" }),
			row("failed", { id: "b" }),
			row("skipped", { id: "c", note: "No credits left" }),
			row("skipped", { id: "d" }),
		])
			.findAll(".helper-note")
			.map((n) => n.text());
		expect(notes).toEqual(["Timed out", "Failed", "No credits left", "Skipped"]);
	});

	it("shows Not run and Stopped", () => {
		const w = mountRows([row("notrun", { id: "a" }), row("stopped", { id: "b" })]);
		expect(w.findAll(".helper-note").map((n) => n.text())).toEqual(["Not run", "Stopped"]);
	});

	it("says nothing under a done or unknown row", () => {
		const w = mountRows([row("done", { id: "a" }), row("unknown", { id: "b" })]);
		expect(w.findAll(".helper-title")).toHaveLength(2);
		expect(w.find(".helper-note").exists()).toBe(false);
	});
});

describe("HelperRows time", () => {
	it("shows how long a done helper took, in whole seconds and at least one", () => {
		const w = mountRows([
			row("done", { id: "a", durationMs: 8200 }),
			row("done", { id: "b", durationMs: 120 }),
		]);
		expect(w.findAll(".helper-time").map((n) => n.text())).toEqual(["8s", "1s"]);
	});

	it("shows no time it does not have, and none on a row that is not done", () => {
		const w = mountRows([row("done", { id: "a" }), row("failed", { id: "b", durationMs: 5000 })]);
		expect(w.findAll(".helper-title")).toHaveLength(2);
		expect(w.find(".helper-time").exists()).toBe(false);
	});
});

describe("HelperRows findings", () => {
	it("opens a finished row to what it found", async () => {
		const w = mountRows([row("done", { findings: "Three invoices are **overdue**." })]);
		const button = w.get("button.helper-line");
		expect(button.attributes("aria-expanded")).toBe("false");
		expect(w.text()).not.toContain("overdue");

		await button.trigger("click");
		expect(button.attributes("aria-expanded")).toBe("true");
		expect(w.get(".helper-findings strong").text()).toBe("overdue");

		await button.trigger("click");
		expect(button.attributes("aria-expanded")).toBe("false");
		expect(w.find(".helper-findings").exists()).toBe(false);
	});

	it("has nothing to open without findings", () => {
		const w = mountRows([row("done")]);
		expect(w.get(".helper-title").text()).toBe("Invoices");
		expect(w.find("button").exists()).toBe(false);
		expect(w.find("[aria-expanded]").exists()).toBe(false);
	});

	// Vitest keeps this component's stylesheet (vitest.config.js).
	it("lets a column's own alignment win", async () => {
		const findings = "| a | b | c | d |\n|---|:--|:-:|--:|\n| 1 | 2 | 3 | 4 |";
		const w = mountRows([row("done", { findings })]);
		document.body.appendChild(w.element);
		await w.get("button").trigger("click");
		const align = (selector) => w.findAll(selector).map((cell) => getComputedStyle(cell.element).textAlign);
		expect(align("th")).toEqual(["left", "left", "center", "right"]);
		expect(align("td")).toEqual(["left", "left", "center", "right"]);
		w.element.remove();
	});

	it("highlights code in a dark box, as the reply does", async () => {
		// In the app, the block renderer around the card loads highlight.js when it mounts.
		await ensureHljs();
		const w = mountRows([row("done", { findings: "```python\nimport frappe\n```" })]);
		await w.get("button").trigger("click");
		expect(w.get(".helper-findings pre .hljs-keyword").text()).toBe("import");
		// The token colours (hljs-theme.css) are pastel: unreadable on a light box.
		const box = getComputedStyle(w.get(".helper-findings pre").element);
		expect([box.backgroundColor, box.color]).toEqual(["rgb(30, 41, 59)", "rgb(226, 232, 240)"]);
	});

	it("renders no image from findings", async () => {
		const findings = "before ![x](https://example.invalid/a.png) after";
		const w = mountRows([row("done", { findings })]);
		await w.get("button").trigger("click");
		expect(w.get(".helper-findings").text()).toContain("before");
		expect(w.find("img").exists()).toBe(false);
	});
});

describe("HelperRows status icons", () => {
	it.each([
		["queued", "Queued", "queued"],
		["running", "Running", "running"],
		["done", "Done", "success"],
		["failed", "Failed", "error"],
		["skipped", "Skipped", "declined"],
		["notrun", "Not run", "stopped"],
		["stopped", "Stopped", "stopped"],
		["unknown", "Outcome unknown", "unknown"],
	])("gives a %s row its own icon and status word", (status, word, chip) => {
		const w = mountRows([row(status)], { streaming: true });
		const icon = w.get(".status-chip");
		expect(icon.classes()).toContain(`chip-${chip}`);
		expect(icon.attributes("role")).toBe("img");
		expect(icon.attributes("aria-label")).toBe(word);
		// Only a finished helper is ticked, and only a running one moves.
		expect(hasCheckmark(w)).toBe(status === "done");
		expect(w.find(".chip-spinner").exists()).toBe(status === "running");
		expect(w.find(".shimmer-text.is-active").exists()).toBe(status === "running");
	});

	it("draws queued as a still hollow circle and unknown as a dash", () => {
		const shapes = (status) =>
			[...mountRows([row(status)]).get(".status-chip svg").element.children].map((el) => el.tagName);
		expect(shapes("queued")).toEqual(["circle"]);
		expect(shapes("unknown")).toEqual(["path"]);
	});
});
