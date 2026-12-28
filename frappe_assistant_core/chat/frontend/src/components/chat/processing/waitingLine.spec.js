import { describe, expect, it } from "vitest";
import { waitingLine, waitingTip } from "./waitingLine";

const tool = (over) => ({ type: "tool_call", tool_name: "list_documents", input: { doctype: "Item" }, status: "success", ...over });
const line = (blocks, fileCount = 0) => waitingLine({ blocks, fileCount, busyRetrying: false });

// A card follows its tool, so the last block is often not the step.
const card = (over) => ({ type: "interaction", id: "t1", status: "resolved", ...over });

const STOP = "Use Stop to cancel a long request.";
const NEW_LINE = "Shift+Enter adds a new line.";
const CLICK_A_STEP = "Click a step to see what it read.";
const offered = (blocks, options) => new Set([0, 1, 2, 3, 4, 5].map((n) => waitingTip(blocks, n, options)));

describe("waitingLine", () => {
	it("says only what is known before anything comes back", () => {
		expect(line([])).toBe("Reading your question");
		expect(line([], 1)).toBe("Reading your question and your file");
		expect(line([], 3)).toBe("Reading your question and your files");
	});

	it("follows the last thing that happened", () => {
		expect(line([{ type: "thinking", isStreaming: false }])).toBe("Working out the next step");
		expect(line([tool()])).toBe("Working through the results");
		expect(line([tool({ result: { success: false } })])).toBe("Dealing with an error");
		expect(line([tool({ status: "cancelled" })])).toBe("Carrying on");
		expect(line([tool({ tool_name: "get_skill", isInternal: true })])).toBe("Working out the next step");
	});

	it("judges the last step, not the last block", () => {
		expect(line([tool({ id: "t1" }), card()])).toBe("Working through the results");
		expect(line([tool({ id: "t1" }), card({ status: "rejected" })])).toBe("Carrying on");
		expect(line([tool({ status: "running" }), tool()])).toBe("Carrying on");
		expect(line([{ type: "plan" }])).toBe("Reading your question");
		expect(line([{ type: "text", content: "Here" }])).toBe("Carrying on");
	});

	it("does not call a declined step an error", () => {
		// The runtime reports a call the person turned down as a failed one.
		const declined = tool({ id: "t1", status: "error" });
		expect(line([declined, card({ status: "rejected" })])).toBe("Carrying on");
	});

	it("claims no results from a status it does not know", () => {
		expect(line([tool({ status: "completed" })])).toBe("Carrying on");
	});

	it("says the retry over anything the blocks show", () => {
		const waiting = waitingLine({ blocks: [tool()], fileCount: 0, busyRetrying: true });
		expect(waiting).toBe("FAC Cloud is busy, retrying…");
	});
});

describe("waitingTip", () => {
	it("does not teach a key that a phone lacks", () => {
		expect(offered([], { touch: true })).toEqual(new Set([STOP]));
	});

	it("offers a PDF only after records were looked up", () => {
		expect(waitingTip([tool()], 0)).toBe("Ask for this as a PDF to share it.");
		expect(offered([])).toEqual(new Set([STOP, NEW_LINE]));
		expect(offered([tool({ result: { success: false } })])).toEqual(new Set([STOP, NEW_LINE, CLICK_A_STEP]));
	});

	it("offers a step to click only when there is one", () => {
		expect(offered([tool({ tool_name: "run_script" })])).toEqual(new Set([STOP, NEW_LINE, CLICK_A_STEP]));
		expect(offered([tool({ tool_name: "get_skill", isInternal: true })])).toEqual(new Set([STOP, NEW_LINE]));
	});

	it("takes any number as the pick", () => {
		expect(waitingTip([], 7.9)).toBe(NEW_LINE);
		expect(waitingTip([], -2)).toBe(STOP);
	});
});
