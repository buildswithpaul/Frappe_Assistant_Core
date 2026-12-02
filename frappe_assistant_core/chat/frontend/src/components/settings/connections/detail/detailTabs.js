import { __ } from "@/utils/i18n";
import PromptsTab from "./PromptsTab.vue";
import ResourcesTab from "./ResourcesTab.vue";
import SkillsTab from "./SkillsTab.vue";
import ToolsTab from "./ToolsTab.vue";

// The detail view's tabs (a label is a function so it reads the locale when shown), in display order. A tab joins by adding an entry; its
// component receives `connection` and may emit `unsupported` when AR cannot
// serve it, which hides the tab. `countField` names the row field an AR that
// predates the tab never sends: the row lacking it hides the tab up front.
export const DETAIL_TABS = [
	{ key: "tools", label: () => __("Tools"), component: ToolsTab },
	{ key: "skills", label: () => __("Skills"), component: SkillsTab, countField: "skill_count" },
	{ key: "prompts", label: () => __("Prompts"), component: PromptsTab },
	{ key: "resources", label: () => __("Resources"), component: ResourcesTab, countField: "resource_count" },
];

export const DEFAULT_TAB = "tools";
