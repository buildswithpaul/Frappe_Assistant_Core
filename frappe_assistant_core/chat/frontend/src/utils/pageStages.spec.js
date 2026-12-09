import { describe, expect, it } from "vitest";

import { drawStrip, rollUp, STAGE_STATES, stageCell } from "./pageStages";

describe("stageCell", () => {
	it("is current up to the expected days, warning past it, late past max", () => {
		expect(stageCell({ label: "Material", status: "active", days: 3, norm: [3, 6] }).state).toBe("current");
		expect(stageCell({ label: "Material", status: "active", days: 4, norm: [3, 6] }).state).toBe("warning");
		expect(stageCell({ label: "Material", status: "active", days: 13, norm: [3, 6] })).toMatchObject({
			state: "late",
			text: "13d",
			normText: "13d (norm 3/6)",
			days: 13,
		});
	});
	it("keeps the max itself a warning and only days past it late", () => {
		expect(stageCell({ label: "X", status: "active", days: 6, norm: [3, 6] }).state).toBe("warning");
		expect(stageCell({ label: "X", status: "active", days: 7, norm: [3, 6] }).state).toBe("late");
	});
	it("is current with no norm, and never negative", () => {
		expect(stageCell({ label: "X", status: "active", days: -2, norm: null })).toMatchObject({
			state: "current",
			text: "0d",
			days: 0,
		});
	});
	it("treats a norm that is not two finite numbers as no norm", () => {
		for (const norm of [[undefined, 6], ["a", "b"], [3], [NaN, 6]]) {
			const cell = stageCell({ label: "X", status: "active", days: 4, norm });
			expect(cell).toMatchObject({ state: "current", normText: "4d" });
			expect(cell.detail).not.toContain("NaN");
			expect(cell.detail).not.toContain("norm");
		}
	});
	it("reads a reversed norm as [low, high]", () => {
		expect(stageCell({ label: "X", status: "active", days: 4, norm: [6, 3] }).state).toBe("warning");
	});
	it("maps done, pending and na", () => {
		expect(stageCell({ label: "X", status: "done" })).toMatchObject({ state: "done", text: "✓" });
		expect(stageCell({ label: "X", status: "pending" }).state).toBe("not_started");
		expect(stageCell({ label: "X", status: "na" })).toMatchObject({ state: "not_applicable", text: "" });
	});
	it("names the stage and its days in the detail", () => {
		const cell = stageCell({ label: "Material", status: "active", days: 13, norm: [3, 6] });
		expect(cell.detail).toContain("Material");
		expect(cell.detail).toContain("13");
	});
});

describe("rollUp", () => {
	const stages = [
		{ key: "mat", label: "Material" },
		{ key: "cut", label: "Cutting" },
		{ key: "qc", label: "Quality" },
	];
	const c = (status, days, norm) => stageCell({ label: "", status, days, norm });
	it("shows each stage's worst child state, done only when every child that needs it is done", () => {
		const r = rollUp(
			[
				{ cells: { mat: c("done"), cut: c("done"), qc: c("na") } },
				{ cells: { mat: c("active", 13, [3, 6]), cut: c("pending"), qc: c("na") } },
			],
			stages,
		);
		expect(r.cells.mat.state).toBe("late");
		expect(r.cells.cut.state).toBe("not_started");
		expect(r.cells.qc.state).toBe("not_applicable");
		expect(r.linesDone).toBe(1);
		expect(r.lines).toBe(2);
	});
	it("copies the worst child's cell with the most days when several share the worst state", () => {
		const r = rollUp(
			[
				{ cells: { mat: c("active", 5, [1, 2]) } },
				{ cells: { mat: c("active", 13, [1, 2]) } },
				{ cells: { mat: c("active", 8, [1, 2]) } },
			],
			stages,
		);
		expect(r.cells.mat).toMatchObject({ state: "late", text: "13d" });
	});
	it("takes the current stage and days from the least-advanced child", () => {
		const r = rollUp(
			[
				{ cells: { mat: c("done"), cut: c("done"), qc: c("active", 2, [1, 2]) } },
				{ cells: { mat: c("done"), cut: c("active", 5, [3, 6]), qc: c("pending") } },
			],
			stages,
		);
		expect(r.current).toMatchObject({ key: "cut", label: "Cutting", days: 5 });
	});
	it("breaks a tie on the higher days", () => {
		const r = rollUp(
			[{ cells: { mat: c("active", 2, [3, 6]) } }, { cells: { mat: c("active", 9, [3, 6]) } }],
			stages,
		);
		expect(r.current).toMatchObject({ key: "mat", days: 9 });
	});
	it("has no current stage when every child is done", () => {
		const r = rollUp([{ cells: { mat: c("done"), cut: c("done"), qc: c("done") } }], stages);
		expect(r.current).toBeNull();
	});
	it("treats a missing cell as not applicable", () => {
		expect(rollUp([{ cells: { mat: c("done") } }], stages).cells.cut.state).toBe("not_applicable");
	});
	it("lists the six states in roll-up order", () => {
		expect(STAGE_STATES).toEqual(["late", "warning", "current", "not_started", "done", "not_applicable"]);
	});
});

describe("drawStrip", () => {
	const stages = [
		{ key: "mat", label: "Material" },
		{ key: "cut", label: "Cutting" },
		{ key: "qc", label: "Quality" },
	];
	const cells = {
		mat: stageCell({ label: "Material", status: "done" }),
		cut: stageCell({ label: "Cutting", status: "active", days: 13, norm: [3, 6] }),
		qc: stageCell({ label: "Quality", status: "pending" }),
	};
	it("draws one focusable cell per stage, in stage order, with its detail", () => {
		const strip = drawStrip(stages, cells);
		expect(strip.classList.contains("mk-strip")).toBe(true);
		expect(strip.classList.contains("mk-strip-thin")).toBe(false);
		expect(strip.style.getPropertyValue("--mk-stages")).toBe("3");
		const spans = [...strip.querySelectorAll(".mk-stage")];
		expect(spans.map((s) => s.className)).toEqual([
			"mk-stage mk-stage-done",
			"mk-stage mk-stage-late",
			"mk-stage mk-stage-not_started",
		]);
		expect(spans.map((s) => s.textContent)).toEqual(["✓", "13d", ""]);
		spans.forEach((s, i) => {
			const detail = cells[stages[i].key].detail;
			expect(s.dataset.detail).toBe(detail);
			expect(s.getAttribute("aria-label")).toBe(detail);
			expect(s.getAttribute("tabindex")).toBe("0");
		});
	});
	it("draws a thin strip with no text", () => {
		const strip = drawStrip(stages, cells, { thin: true });
		expect(strip.classList.contains("mk-strip-thin")).toBe(true);
		const spans = [...strip.querySelectorAll(".mk-stage")];
		expect(spans).toHaveLength(3);
		spans.forEach((s) => expect(s.textContent).toBe(""));
	});
	it("draws a missing cell as not applicable", () => {
		const strip = drawStrip(stages, {});
		expect(strip.querySelectorAll(".mk-stage-not_applicable")).toHaveLength(3);
	});
});
