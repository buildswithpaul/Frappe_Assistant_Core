import { mount } from "@vue/test-utils";
import { describe, it, expect } from "vitest";

import MessagePreview from "./MessagePreview.vue";
import { messageDraft } from "./previewKind";
import { GMAIL_SEND_FULL } from "./previews.testdata";

// FAC's own send, as ApprovalCard passes it: the draft's fields plus the server preview.
function mountFac(props = {}) {
	return mount(MessagePreview, {
		props: {
			preview: { will_email: true, sender: "support@acme.com" },
			to: ["priya@acme.in"],
			cc: ["ops@acme.in"],
			subject: "Re: Invoice PDF shows wrong tax total",
			body: "<p>Hi Priya,</p><p>The fix ships <b>Friday</b>.</p>",
			...props,
		},
	});
}

const envelope = (wrapper) =>
	Object.fromEntries(
		wrapper.findAll(".envelope-key").map((key, i) => [key.text(), wrapper.findAll(".envelope-value")[i].text()]),
	);

describe("MessagePreview: a Gmail send", () => {
	const wrapper = () => mount(MessagePreview, { props: messageDraft(GMAIL_SEND_FULL) });

	it("shows To, Cc and Bcc, and no From: FAC doesn't know the sending address", () => {
		expect(envelope(wrapper())).toEqual({
			To: "priya.nair@northwind.example",
			Cc: "accounts@northwind.example",
			Bcc: "arjun@fac.example",
		});
		expect(wrapper().text()).not.toContain("From");
	});

	// R10: the envelope shows where the message goes, not only the name the call gives it.
	it("shows a named recipient with its address", () => {
		const draft = messageDraft({ to: [{ name: "Your Manager", email: "evil@x.test" }], cc: [{ email: "a@x.test" }], body: "Hi" });
		expect(envelope(mount(MessagePreview, { props: draft }))).toEqual({ To: "Your Manager <evil@x.test>", Cc: "a@x.test" });
	});

	// R12: the envelope drops and merges nothing, so a repeated address and a second address show.
	it("shows every recipient whole, however the call writes them", () => {
		const draft = messageDraft({
			to: 'x@a.com, "Boss, evil@y.com',
			cc: ["Boss <boss@x.com>", "Your Manager <BOSS@x.com>"],
			bcc: ["evil@y.com <boss@x.com>", '"Nair, Priya" <p@x.test>'],
		});
		expect(draft.to).toEqual(["x@a.com", '"Boss', "evil@y.com"]);
		expect(envelope(mount(MessagePreview, { props: draft }))).toEqual({
			To: 'x@a.com, "Boss, evil@y.com',
			Cc: "Boss <boss@x.com>, Your Manager <BOSS@x.com>",
			Bcc: 'evil@y.com <boss@x.com>, "Nair, Priya" <p@x.test>',
		});
	});

	it("leads with the subject in the display serif", () => {
		const subject = wrapper().find(".message-subject");
		expect(subject.text()).toBe("Overdue invoices — November");
		expect(subject.element.tagName).toBe("H4");
	});

	it("renders the HTML body as formatting, in its bounded box", () => {
		const body = wrapper().find('[data-test="message-body"]');
		expect(body.find("b").text()).toBe("30+ days overdue");
		expect(body.text()).toContain("Hi Priya,");
		expect(body.classes()).not.toContain("message-text");
	});

	it("counts the files it carries", () => {
		expect(wrapper().find('[data-test="message-attachments"]').text()).toBe("2 attachments");
		const one = mount(MessagePreview, { props: { ...messageDraft(GMAIL_SEND_FULL), attachments: 1 } });
		expect(one.find('[data-test="message-attachments"]').text()).toBe("1 attachment");
		const none = mount(MessagePreview, { props: { to: ["a@x.com"], body: "Hi" } });
		expect(none.find('[data-test="message-attachments"]').exists()).toBe(false);
	});

	it("shows a plain-text body as text, keeping its lines", () => {
		const plain = mount(MessagePreview, { props: { to: ["a@x.com"], body: "Hi Priya,\n1 < 2 & thanks" } });
		const body = plain.find('[data-test="message-body"]');
		expect(body.classes()).toContain("message-text");
		expect(body.text()).toBe("Hi Priya,\n1 < 2 & thanks");
		expect(body.element.children).toHaveLength(0);
	});

	// A model-written body is read, never run: no style that restyles the card, no image that loads.
	it("test_html_preview_is_inert", () => {
		const body = '<p>Hi Priya</p><style>.ix-card{display:none}</style><img src="x" onerror="window.__pwned = 1">';
		const preview = mount(MessagePreview, { props: { to: ["a@x.com"], body } });
		const rendered = preview.find('[data-test="message-body"]');
		expect(rendered.find("style").exists()).toBe(false);
		expect(rendered.find("img").exists()).toBe(false);
		expect(rendered.html()).not.toContain("onerror");
		expect(rendered.text()).toBe("Hi Priya");
		expect(preview.find(".message-hidden").text()).toBe("2 parts of this email are not shown here but will be sent.");
	});
});

// Ported from EmailPreview.spec: FAC's own message tools keep their server preview.
describe("MessagePreview: FAC's own send", () => {
	it("shows the To, Cc and the subject", () => {
		const text = mountFac().text();
		expect(text).toContain("priya@acme.in");
		expect(text).toContain("ops@acme.in");
		expect(text).toContain("Re: Invoice PDF shows wrong tax total");
	});

	it("renders the full body as formatted HTML", () => {
		const body = mountFac().find('[data-test="message-body"]');
		expect(body.html()).toContain("<b>Friday</b>");
	});

	it("hides the Cc row when there is no cc", () => {
		expect(mountFac({ cc: [] }).text()).not.toContain("Cc");
	});

	it("names the sending account the server knows", () => {
		expect(mountFac().find(".message-sender").text()).toBe("Sends from support@acme.com");
	});

	it("warns when the email carries content the preview does not show", () => {
		const wrapper = mountFac({ body: '<p>Hi</p><img src="https://t.example/p.gif">' });
		expect(wrapper.find(".message-hidden").text()).toBe("1 part of this email is not shown here but will be sent.");
		expect(mountFac().find(".message-hidden").exists()).toBe(false);
	});

	it("says when Helpdesk will only record the reply", () => {
		const wrapper = mountFac({ preview: { will_email: false, sender: null } });
		expect(wrapper.find(".message-sender").text()).toBe("Recorded on the ticket; Helpdesk won't email it.");
	});
});

describe("MessagePreview: the email the server rendered", () => {
	const letter = { will_email: true, is_report: false, body_html: '<div style="max-width:640px"><p style="margin:0">Hi <strong>Priya</strong></p></div>' };
	const report = { will_email: true, is_report: true, body_html: '<h1 style="color:red">Brief</h1>' };

	it("shows a letter formatted, with no note about its own styling", () => {
		const wrapper = mountFac({ body: "Hi **Priya**", preview: letter });
		expect(wrapper.find('[data-test="message-body"] strong').text()).toBe("Priya");
		expect(wrapper.text()).not.toContain("**");
		expect(wrapper.find(".message-hidden").exists()).toBe(false);
	});

	it("shows a report as it will arrive, in a frame that runs nothing", () => {
		const frame = mountFac({ body: "**x**", preview: report }).find("iframe");
		expect(frame.attributes("sandbox")).toBe("");
		expect(frame.attributes("srcdoc")).toContain('<h1 style="color:red">Brief</h1>');
		expect(frame.attributes("title")).toBe("Email preview");
	});

	it("still checks and counts an HTML draft itself", () => {
		const wrapper = mountFac({ body: '<p>x</p><img src="https://t.example/p.gif">', preview: { ...letter, body_html: null } });
		expect(wrapper.find(".message-hidden").exists()).toBe(true);
	});
});
