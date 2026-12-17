import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { billing } from "@/api/domains/billing.js";

const NOT_READY =
	"The tax invoice for AR-INV-2026-00343 isn't ready yet. We'll email it to you as soon as it is.";

function pdfResponse(disposition = 'attachment; filename="AR-INV-2026-00343.pdf"') {
	return {
		ok: true,
		status: 200,
		headers: new Headers({ "Content-Type": "application/pdf", "Content-Disposition": disposition }),
		blob: async () => new Blob(["%PDF-1.4"], { type: "application/pdf" }),
	};
}

function jsonResponse(message) {
	return {
		ok: true,
		status: 200,
		headers: new Headers({ "Content-Type": "application/json" }),
		json: async () => ({ message }),
	};
}

describe("billing.downloadInvoicePdf", () => {
	let clicked;
	beforeEach(() => {
		clicked = [];
		global.URL.createObjectURL = vi.fn(() => "blob:invoice");
		global.URL.revokeObjectURL = vi.fn();
		vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
			clicked.push({ href: this.href, download: this.download });
		});
		vi.spyOn(window, "open").mockImplementation(() => null);
	});
	afterEach(() => vi.restoreAllMocks());

	it("downloads a ready PDF without leaving the page", async () => {
		global.fetch = vi.fn().mockResolvedValue(pdfResponse());

		await billing.downloadInvoicePdf("AR-INV-2026-00343");

		const [url, opts] = global.fetch.mock.calls[0];
		expect(url).toBe(
			"/api/method/frappe_assistant_core.chat.api.download_invoice_pdf?ar_invoice_name=AR-INV-2026-00343"
		);
		expect(opts.credentials).toBe("same-origin");
		expect(clicked).toEqual([{ href: "blob:invoice", download: "AR-INV-2026-00343.pdf" }]);
		expect(window.open).not.toHaveBeenCalled();
	});

	it("names the file after the invoice when the server gives no name", async () => {
		global.fetch = vi.fn().mockResolvedValue(pdfResponse("attachment"));

		await billing.downloadInvoicePdf("AR-INV-2026-00343");

		expect(clicked[0].download).toBe("AR-INV-2026-00343.pdf");
	});

	it("gives back the reason when the PDF is not ready, and downloads nothing", async () => {
		global.fetch = vi.fn().mockResolvedValue(jsonResponse({ success: false, error: NOT_READY }));

		await expect(billing.downloadInvoicePdf("AR-INV-2026-00343")).rejects.toThrow(NOT_READY);
		expect(clicked).toEqual([]);
		expect(window.open).not.toHaveBeenCalled();
	});

	it("marks a PDF that is not ready yet, so the page can say it gently", async () => {
		global.fetch = vi
			.fn()
			.mockResolvedValue(jsonResponse({ success: false, not_ready: true, error: "Almost ready" }));

		const err = await billing.downloadInvoicePdf("AR-INV-2026-00343").catch((e) => e);

		expect(err.message).toBe("Almost ready");
		expect(err.notReady).toBe(true);
	});

	it("says billing is not available when the server has no billing", async () => {
		global.fetch = vi
			.fn()
			.mockResolvedValue(
				jsonResponse({ billing_available: false, error: "Billing is not available on this server." })
			);

		await expect(billing.downloadInvoicePdf("AR-INV-2026-00343")).rejects.toThrow(
			"Billing is not available on this server."
		);
	});

	it("says the server could not be reached when the request fails", async () => {
		global.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));

		await expect(billing.downloadInvoicePdf("AR-INV-2026-00343")).rejects.toThrow(
			"Can't reach the server. Check your connection and try again."
		);
	});

	it("shows Frappe's own refusal in words, not as a page of JSON", async () => {
		global.fetch = vi.fn().mockResolvedValue({
			ok: false,
			status: 403,
			headers: new Headers({ "Content-Type": "application/json" }),
			text: async () =>
				JSON.stringify({
					_server_messages: JSON.stringify([
						JSON.stringify({ message: "Only System Managers can download invoices." }),
					]),
				}),
		});

		await expect(billing.downloadInvoicePdf("AR-INV-2026-00343")).rejects.toThrow(
			"Only System Managers can download invoices."
		);
	});
});
