import PromptsTab from "./PromptsTab.vue";
import ResourcesTab from "./ResourcesTab.vue";
import SkillsTab from "./SkillsTab.vue";
import ToolsTab from "./ToolsTab.vue";

// The detail view's tabs, in display order. A tab joins by adding an entry; its
// component receives `connection` and may emit `unsupported` when AR cannot
// serve it, which hides the tab.
export const DETAIL_TABS = [
	{ key: "tools", label: "Tools", component: ToolsTab },
	{ key: "skills", label: "Skills", component: SkillsTab },
	{ key: "prompts", label: "Prompts", component: PromptsTab },
	{ key: "resources", label: "Resources", component: ResourcesTab },
];

export const DEFAULT_TAB = "tools";
