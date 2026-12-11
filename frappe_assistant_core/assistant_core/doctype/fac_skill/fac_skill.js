// Frappe Assistant Core - AI Assistant integration for Frappe Framework
// Copyright (C) 2025 Paul Clinton
// AGPL-3.0 License

// A local copy of a marketplace record says when a pack update changed its original.
frappe.ui.form.on("FAC Skill", {
	refresh(frm) {
		const update = frm.doc.__onload && frm.doc.__onload.original_update;
		if (!update) return;
		const link = update.changes_url
			? ` <a href="${encodeURI(update.changes_url)}" target="_blank" rel="noopener noreferrer">${__("See what changed")}</a>`
			: "";
		const original = frappe.utils.escape_html(update.title);
		frm.set_intro(
			__("The marketplace original {0} has been updated since this copy was made.", [original]) + link,
			"yellow"
		);
	},
});
