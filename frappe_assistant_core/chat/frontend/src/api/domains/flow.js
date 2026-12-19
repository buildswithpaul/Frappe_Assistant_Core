import { baseCall, getCall } from "../_core";

// Frappe Flow's use of FAC Cloud for its models (flow/fac_cloud.py). All three
// endpoints are System Manager only.
export const flow = {
	getStatus: () => getCall("frappe_assistant_core.flow.fac_cloud.get_flow_status"),

	enable: () => baseCall("frappe_assistant_core.flow.fac_cloud.use_fac_cloud_in_flow"),

	stop: () => baseCall("frappe_assistant_core.flow.fac_cloud.stop_using_fac_cloud_in_flow"),
};
