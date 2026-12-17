import { describe, it, expect } from "vitest";

import { MESSAGE_TOOLS, emailFrame, isMessageTool, renderMessageBody } from "./messageTools";

describe("isMessageTool", () => {
	it("matches the message tools by their exact bare name", () => {
		expect(isMessageTool("send_email")).toBe(true);
		expect(isMessageTool("reply_to_helpdesk_ticket")).toBe(true);
	});

	it("matches the CRM email tool", () => {
		expect(isMessageTool("send_crm_email")).toBe(true);
	});

	it("does not match a BYO server's prefixed tool or anything else", () => {
		for (const name of ["myserver_send_email", "create_document", "", null, undefined, "toString"]) {
			expect(isMessageTool(name)).toBe(false);
		}
	});
});

describe("MESSAGE_TOOLS.read", () => {
	it("reads send_email's recipients, cc, subject and body from its input", () => {
		const out = MESSAGE_TOOLS.send_email.read({
			recipients: ["a@x.com"],
			cc: ["b@x.com"],
			subject: "Hi",
			message: "Body",
		});
		expect(out).toEqual({ to: ["a@x.com"], cc: ["b@x.com"], subject: "Hi", body: "Body" });
	});

	it("leaves the reply's recipient and subject to the server preview", () => {
		const out = MESSAGE_TOOLS.reply_to_helpdesk_ticket.read({ ticket: "12", message: "<p>Hi</p>" });
		expect(out).toEqual({ to: null, cc: [], subject: null, body: "<p>Hi</p>" });
		expect(MESSAGE_TOOLS.reply_to_helpdesk_ticket.previewArgs({ ticket: "12", message: "**Hi**" })).toEqual({ ticket: "12", message: "**Hi**" });
	});
});

describe("MESSAGE_TOOLS.send_crm_email", () => {
	it("previews the record and reads the draft from the input", () => {
		const entry = MESSAGE_TOOLS.send_crm_email;
		expect(entry.sendLabel).toBe("Send email");
		expect(entry.previewArgs({ doctype: "CRM Lead", name: "CRM-LEAD-1", subject: "x" })).toEqual({
			doctype: "CRM Lead",
			name: "CRM-LEAD-1",
		});
		expect(entry.read({ recipients: [], cc: ["c@x.com"], subject: "S", message: "M" })).toEqual({
			to: [],
			cc: ["c@x.com"],
			subject: "S",
			body: "M",
		});
	});
});

describe("renderMessageBody", () => {
	it("returns plain text as text, with its line breaks, and no HTML", () => {
		expect(renderMessageBody("a\nb")).toEqual({ html: "", text: "a\nb", hiddenCount: 0 });
	});

	it("never reads plain text as markup", () => {
		expect(renderMessageBody("1 < 2 & 3\nok")).toEqual({ html: "", text: "1 < 2 & 3\nok", hiddenCount: 0 });
	});

	it("sanitises HTML with the strict preview allowlist", () => {
		const { html, text } = renderMessageBody('<p>x</p><style>p{color:red}</style><table background="https://t.example/b"><tr><td>c</td></tr></table>');
		expect(text).toBe("");
		expect(html).toContain("<p>x</p>");
		expect(html).not.toContain("style");
		expect(html).not.toContain("t.example");
	});

	it("strips scripts and images", () => {
		const { html } = renderMessageBody('<p>x</p><script>alert(1)</script><img src=x onerror="y()">');
		expect(html).toContain("<p>x</p>");
		expect(html).not.toContain("script");
		expect(html).not.toContain("img");
	});

	it("counts the elements it left out, which the email still carries", () => {
		const { hiddenCount } = renderMessageBody('<p>x</p><img src="https://t.example/p.gif"><script>1</script>');
		expect(hiddenCount).toBe(2);
		expect(renderMessageBody("<p>plain</p>").hiddenCount).toBe(0);
	});

	it("does not count table layout, which hides nothing", () => {
		const table =
			'<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;"><tr><th align="left">Invoice</th><td align="right" style="text-align: right; vertical-align: top">1</td></tr></table>';
		expect(renderMessageBody(table).hiddenCount).toBe(0);
	});

	it("counts a style that could change what the reader sees", () => {
		for (const style of ["color:#fff", "text-align:left;display:none", "font-size:0", "text-align:url(https://t.example)"]) {
			expect(renderMessageBody(`<p style="${style}">x</p>`).hiddenCount).toBe(1);
		}
	});

	it("shows text hidden with a class or the hidden attribute", () => {
		const { html, hiddenCount } = renderMessageBody(
			'<p>ok</p><div class="hidden">by class</div><p hidden>by attribute</p>',
		);
		expect(html).toContain("by class");
		expect(html).toContain("by attribute");
		expect(html).not.toContain("class=");
		expect(html).not.toContain("hidden");
		expect(hiddenCount).toBe(2);
	});

	it("drops every element that could fetch a remote URL", () => {
		const { html } = renderMessageBody(
			'<p>x</p><video poster="https://t.example/v.png"></video><svg><image href="https://t.example/s.png"/></svg><audio src="https://t.example/a.mp3"></audio>',
		);
		expect(html).not.toContain("t.example");
	});

	it("shows where a link really goes", () => {
		const { html } = renderMessageBody('<p><a href="https://evil.example/x">your invoice</a></p>');
		expect(html).toContain("your invoice");
		expect(html).toContain("(https://evil.example/x)");
		expect(renderMessageBody('<a href="https://a.example">https://a.example</a>').html).not.toContain("(https://a.example)");
	});

	it("shows text the email would hide with a style", () => {
		const { html } = renderMessageBody('<p>ok</p><div style="display:none">secret instruction</div>');
		expect(html).toContain("secret instruction");
		expect(html).not.toContain("display:none");
	});
});

describe("previewArgs: what the server needs to render the email", () => {
	it("sends send_email's message and report", () => {
		const report = { title: "Brief" };
		expect(MESSAGE_TOOLS.send_email.previewArgs({ message: "**Hi**", report, recipients: ["a@b.c"] })).toEqual({
			message: "**Hi**",
			report,
		});
	});

	it("sends a CRM email's record and message", () => {
		const input = { doctype: "CRM Lead", name: "L-1", message: "Hi", subject: "S" };
		expect(MESSAGE_TOOLS.send_crm_email.previewArgs(input)).toEqual({ doctype: "CRM Lead", name: "L-1", message: "Hi" });
	});
});

describe("emailFrame", () => {
	it("shows link addresses and blocks everything remote", () => {
		const doc = emailFrame('<h1 style="color:red">Brief</h1><a href="https://evil.example/x">your invoice</a>');
		expect(doc).toContain("your invoice</a> (https://evil.example/x)");
		expect(doc).toContain("default-src 'none'");
		expect(doc).toContain('style="color:red"');
	});
});
