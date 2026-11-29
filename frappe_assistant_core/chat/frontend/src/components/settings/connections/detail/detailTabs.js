import ToolsTab from "./ToolsTab.vue";

// The detail view's tabs, in display order. A tab joins by adding an entry; its
// component receives `connection` and may emit `unsupported` when AR cannot
// serve it, which hides the tab.
export const DETAIL_TABS = [{ key: "tools", label: "Tools", component: ToolsTab }];

export const DEFAULT_TAB = "tools";
