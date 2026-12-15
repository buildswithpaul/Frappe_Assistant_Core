// Frappe Assistant Core - AI Assistant integration for Frappe Framework
// Copyright (C) 2025 Paul Clinton
// AGPL-3.0 License

frappe.ui.form.on("FAC Page Group", {
	setup(frm) {
		// Only these can be in a group (fac_page_group.py validates it again).
		frm.set_query("page", "pages", () => ({ filters: { visibility: "Shared", published: 1 } }));
	},
	refresh(frm) {
		if (frm.is_new()) return;
		// The trailing slash is the app's scope (chat/page_app/manifest.py app_path).
		frm.add_custom_button(__("Open app"), () =>
			window.open(`/fac-app/group/${encodeURIComponent(frm.doc.name)}/app`, "_blank", "noopener")
		);
	},
});
