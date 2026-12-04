// Dev-only stand-in for @/api/client (aliased in dev/vite.config.js): the previews the cards ask
// for come back from here, and any other call resolves to {} so the harness never hits a server.
const resolved = (value) => async () => value;
const notFetched = async () => {
	throw new Error("not fetched in the harness");
};

const INVOICE = {
	doctype_label: "Sales Invoice",
	title: "Crest Hospitality",
	docstatus: 0,
	status: "Draft",
	identifying: [
		{ label: "Customer", value: "Crest Hospitality" },
		{ label: "Grand Total", value: "₹ 1,18,000.00" },
	],
	values: {},
};
const TODO = {
	doctype_label: "ToDo",
	title: "Call the bank",
	docstatus: 0,
	status: "Open",
	identifying: [],
	values: { status: "Open", priority: "Low" },
};

const domains = {
	records: { preview: async (doctype) => (doctype === "ToDo" ? TODO : INVOICE) },
	tools: {
		messagePreview: notFetched,
		currentCode: notFetched,
		fieldPlacement: notFetched,
		codeGoingLive: resolved([]),
	},
};

const domain = (name) => new Proxy(domains[name] || {}, { get: (calls, key) => calls[key] || resolved({}) });

export const api = new Proxy({}, { get: (_, name) => (typeof name === "string" ? domain(name) : undefined) });
export default api;
