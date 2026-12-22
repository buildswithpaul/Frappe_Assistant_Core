import { baseCall, getCall } from "../_core";

// Frappe Flow's use of FAC Cloud for its models (flow/fac_cloud.py) and FAC's triggers in Flow
// (flow/triggers.py). Every endpoint is System Manager only.
export const flow = {
	getStatus: () => getCall("frappe_assistant_core.flow.fac_cloud.get_flow_status"),

	enable: () => baseCall("frappe_assistant_core.flow.fac_cloud.use_fac_cloud_in_flow"),

	stop: () => baseCall("frappe_assistant_core.flow.fac_cloud.stop_using_fac_cloud_in_flow"),

	setTrigger: (trigger, enabled) =>
		baseCall("frappe_assistant_core.flow.triggers.set_flow_trigger", { trigger, enabled }),
};
