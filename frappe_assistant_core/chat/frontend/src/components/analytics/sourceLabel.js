import { __ } from "@/utils/i18n";

// FAC Cloud's "API" source is what /v1 keys spend: Flow's site key, or a key
// made in FAC Cloud Admin. "API" alone means nothing to an admin reading usage.
const SOURCE_LABELS = {
	API: () => __("Flow & API keys"),
};

export function sourceLabel(source) {
	if (!source) return "";
	const label = SOURCE_LABELS[source];
	return label ? label() : source;
}
