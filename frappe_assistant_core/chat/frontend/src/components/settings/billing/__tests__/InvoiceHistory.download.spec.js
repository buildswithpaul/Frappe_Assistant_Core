import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";

const downloadInvoicePdf = vi.fn();
vi.mock("@/api/client", () => ({
	api: { billing: { downloadInvoicePdf: (...a) => downloadInvoicePdf(...a) } },
}));

import InvoiceHistory from "../InvoiceHistory.vue";
import { useToast } from "@/composables/useToast";

const NOT_READY =
	"The tax invoice for AR-INV-2026-00343 isn't ready yet. We'll email it to you as soon as it is.";

function mountHistory() {
	return mount(InvoiceHistory, {
		props: {
			invoices: [{ id: "AR-INV-2026-00343", status: "Paid", amount: 1999, currency: "INR" }],
			formatCurrency: (v) => String(v),
			formatInvoiceDate: (v) => String(v),
			formatStatus: (v) => v,
		},
	});
}

describe("InvoiceHistory download", () => {
	beforeEach(() => {
		window.__ = (s) => s;
		downloadInvoicePdf.mockReset();
		const { toasts } = useToast();
		toasts.value = [];
	});

	it("tells the customer gently, on the page, that the PDF is not ready yet", async () => {
		downloadInvoicePdf.mockRejectedValue(Object.assign(new Error(NOT_READY), { notReady: true }));
		const w = mountHistory();

		await w.find(".download-link").trigger("click");
		await flushPromises();

		expect(downloadInvoicePdf).toHaveBeenCalledWith("AR-INV-2026-00343");
		expect(useToast().toasts.value.map((t) => [t.type, t.message])).toEqual([["success", NOT_READY]]);
	});

	it("shows any other failure as an error", async () => {
		downloadInvoicePdf.mockRejectedValue(new Error(NOT_READY));
		const w = mountHistory();

		await w.find(".download-link").trigger("click");
		await flushPromises();

		expect(useToast().toasts.value.map((t) => [t.type, t.message])).toEqual([["error", NOT_READY]]);
	});

	it("shows nothing when the PDF downloads", async () => {
		downloadInvoicePdf.mockResolvedValue(undefined);
		const w = mountHistory();

		await w.find(".download-link").trigger("click");
		await flushPromises();

		expect(useToast().toasts.value).toEqual([]);
	});

	it("asks for the PDF once when clicked twice quickly", async () => {
		let finish;
		downloadInvoicePdf.mockReturnValue(new Promise((resolve) => (finish = resolve)));
		const w = mountHistory();

		await w.find(".download-link").trigger("click");
		await w.find(".download-link").trigger("click");
		finish();
		await flushPromises();

		expect(downloadInvoicePdf).toHaveBeenCalledTimes(1);
	});
});
