/**
 * FACO API Client
 *
 * Aggregates per-domain API modules under `domains/` into the public
 * `api` object every Vue component imports as `import { api } from
 * "@/api/client"`. Each domain module owns one nested key
 * (`api.chat`, `api.billing`, `api.users`, …) and only imports the
 * shared transport from `_core.js`.
 *
 * Splitting this file by domain keeps each surface focused and
 * navigable — the previous single-file shape grew past 1,200 lines.
 */

import { baseCall, getCall } from "./_core";

import { approvalMode } from "./domains/approvalMode";
import { analytics } from "./domains/analytics";
import { billing } from "./domains/billing";
import { capabilities } from "./domains/capabilities";
import { chat } from "./domains/chat";
import { connections } from "./domains/connections";
import { documents } from "./domains/documents";
import { embedApps } from "./domains/embedApps";
import { facPage } from "./domains/facPage";
import { files } from "./domains/files";
import { init } from "./domains/init";
import { marketplace } from "./domains/marketplace";
import { memories } from "./domains/memories";
import { models } from "./domains/models";
import { notifications } from "./domains/notifications";
import { privacy } from "./domains/privacy";
import { push } from "./domains/push";
import { profile } from "./domains/profile";
import { projects } from "./domains/projects";
import { registration } from "./domains/registration";
import { routingPreferences } from "./domains/routingPreferences";
import { sharedKnowledge } from "./domains/sharedKnowledge";
import { suggestions } from "./domains/suggestions";
import { home } from "./domains/home";
import { imports } from "./domains/imports";
import { feedback } from "./domains/feedback";
import { flow } from "./domains/flow";
import { records } from "./domains/records";
import { support } from "./domains/support";
import { templates } from "./domains/templates";
import { tools } from "./domains/tools";
import { user } from "./domains/user";
import { users } from "./domains/users";
import { workflows } from "./domains/workflows";

export const api = {
	approvalMode,
	records,
	// Low-level escape hatches for callers that need to hit an arbitrary
	// whitelisted endpoint without going through a domain helper.
	call: baseCall,
	get: getCall,

	init,
	chat,
	user,
	billing,
	capabilities,
	connections,
	documents,
	embedApps,
	facPage,
	memories,
	profile,
	projects,
	sharedKnowledge,
	workflows,
	registration,
	suggestions,
	home,
	imports,
	feedback,
	flow,
	support,
	templates,
	models,
	files,
	users,
	analytics,
	notifications,
	marketplace,
	privacy,
	push,
	tools,
	routingPreferences,
};

export default api;
