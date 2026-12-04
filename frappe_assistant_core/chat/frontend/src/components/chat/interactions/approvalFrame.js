/**
 * The shared frame of every approval card (approval-cards spec §5.1, §5.4, §5.6): which app acts,
 * the sentence title, the consequence line, the risk pill and what the two buttons say.
 *
 * Built from the block alone, plus a FAC message tool's server preview once it loads. AR names a
 * connected app's tool on the block (`app`, `app_tool`); an older AR does not, so such a card keeps
 * today's title and shows no chip. Each title is a whole sentence for translators.
 */

import { __ } from "@/utils/i18n";
import { httpsIconUrl } from "@/utils/iconUrl";
import { getSiteLogo } from "@/utils/siteLogo";
import { MESSAGE_TOOLS, isMessageTool } from "@/utils/messageTools";
import { humanToolName, toolVerb } from "@/utils/toolLabel";
import { approvalLevel, baseToolName, isCustomisationRisk, reasonField } from "@/utils/toolNames";
import { approvalHeadline, trustLabel } from "./approvalHeadline";
import { goesLiveFields, isValidateOnly, writeConsequence } from "./customisation";
import { editedFields } from "./edits";
import { documentCount, flattenInput } from "./helpers";
import { appPresentation } from "./preview/presenters";
import {
	isTrashTool,
	peopleOf,
	previewKind,
	reachCount,
	recipientsOf,
} from "./preview/previewKind";

const WRITE_TOOLS = ["create_document", "update_document", "delete_document", "document_action"];
// FAC's own tools that ask by name; AR never prefixes them. Leveled and customisation writes are
// FAC's whatever their name, since AR only grades those.
const MANAGED_TOOLS = new Set([
	...WRITE_TOOLS,
	"start_import",
	"import_opening_balances",
	"run_migration_plan",
	...Object.keys(MESSAGE_TOOLS),
]);
// The Delete button names an app's item only from this list: a tool name is its app's own text, and
// no app-authored words shape a button (spec §3). Anything else says "Delete".
const DELETE_VERBS = {
	message: () => __("Delete message"),
	email: () => __("Delete email"),
	draft: () => __("Delete draft"),
	event: () => __("Delete event"),
	file: () => __("Delete file"),
	folder: () => __("Delete folder"),
	document: () => __("Delete document"),
	spreadsheet: () => __("Delete spreadsheet"),
	presentation: () => __("Delete presentation"),
	label: () => __("Delete label"),
	contact: () => __("Delete contact"),
	task: () => __("Delete task"),
	comment: () => __("Delete comment"),
	page: () => __("Delete page"),
	record: () => __("Delete record"),
};

const appToolOf = (block) => reasonField(block, "app_tool");
const blockApp = (block) => reasonField(block, "app");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const hasText = (value) => typeof value === "string" && value.trim() !== "";
const inputOf = (block) => (isObject(block.input) ? block.input : {});
const amber = (label) => ({ label, tone: "amber" });
const red = (label) => ({ label, tone: "red" });

export const setupRisk = () => amber(__("Changes your site's setup"));
export const reviewRisk = () => amber(__("Check before approving"));

/** This site, as the chip of a card for FAC's own tools names it. */
export function siteApp() {
	return { name: globalThis.location?.hostname || __("This site"), logo: getSiteLogo() };
}

function isManaged(block) {
	if (appToolOf(block)) return false;
	return MANAGED_TOOLS.has(block.tool_name) || Boolean(approvalLevel(block)) || isCustomisationRisk(block);
}

// Another FAC site's record write reads best in FAC's own words: "Create ToDo “Call Blue Harbor”".
function isFacWrite(block) {
	return WRITE_TOOLS.includes(appToolOf(block)) && Boolean(flattenInput(inputOf(block)).doctype);
}

function appOf(block) {
	if (blockApp(block)) return { name: blockApp(block), logo: httpsIconUrl(reasonField(block, "app_icon")) };
	return isManaged(block) ? siteApp() : null;
}

const MANY_CONSEQUENCES = {
	create_document: (count) => __("This will write {0} new records to your ERP, all or none", [count]),
	update_document: (count) => __("This will modify {0} existing records in your ERP, all or none", [count]),
};

function writeLine(block) {
	const many = MANY_CONSEQUENCES[baseToolName(block.tool_name)];
	const count = documentCount(block.input);
	return many && count > 1 ? many(count) : writeConsequence(block.tool_name, block.input, blockApp(block));
}

function reachRisk(action, count) {
	if (action === "draft") return null;
	if (!count) return amber(__("Sends a message"));
	return amber(count === 1 ? __("Sends to 1 person") : __("Sends to {0} people", [count]));
}

function messageTitle(action, who, email, updating = false) {
	if (action === "draft") return updating ? __("Update the draft to {0}", [who]) : __("Save a draft to {0}", [who]);
	if (action === "reply") return __("Reply to {0}", [who]);
	if (action === "forward") return __("Forward to {0}", [who]);
	return email ? __("Send an email to {0}", [who]) : __("Send a message to {0}", [who]);
}

const appAction = (block) => __("{0} in {1}", [humanToolName(appToolOf(block)), blockApp(block)]);

// FAC's message tools: who the call names, else the server preview's title and recipients.
function facMessage(block, preview) {
	const entry = MESSAGE_TOOLS[block.tool_name];
	const draft = entry.read(inputOf(block));
	const named = draft.to || [];
	const reach = peopleOf([...(named.length ? named : preview?.to || []), ...(draft.cc || [])]);
	return {
		title: named.length ? messageTitle("send", named[0], true) : preview?.title || __(entry.sendLabel),
		consequence: preview?.context || "",
		risk: reachRisk("send", reachCount(reach)),
		primaryVerb: __(entry.sendLabel),
		secondaryVerb: __("Don't send"),
	};
}

function appMessage(block) {
	const input = inputOf(block);
	const { kind: action, verb } = toolVerb(appToolOf(block));
	const people = recipientsOf(input);
	const email = hasText(input.subject) || people.some((who) => who.includes("@"));
	const sendVerb = email ? __("Send email") : __("Send message");
	// update_draft changes a draft that exists; create_draft saves a new one.
	const updating = /^update_draft/i.test(appToolOf(block));
	let consequence = __("FACO will send this from your {0} account", [blockApp(block)]);
	if (action === "draft") {
		consequence = updating
			? __("FACO will update this draft in {0}", [blockApp(block)])
			: __("FACO will save this as a draft in {0}", [blockApp(block)]);
	}
	return {
		title: people.length ? messageTitle(action, people[0], email, updating) : appAction(block),
		consequence,
		risk: reachRisk(action, reachCount(people)),
		primaryVerb: action === "send" ? sendVerb : verb,
		secondaryVerb: action === "draft" ? __("Not now") : __("Don't send"),
	};
}

// The item an app's delete or trash tool names, when it is one DELETE_VERBS knows; else null.
function deleteNoun(appTool) {
	const noun = String(appTool).toLowerCase().replace(/^(delete|trash)_/, "");
	return Object.hasOwn(DELETE_VERBS, noun) ? noun : null;
}

function appDelete(block) {
	const noun = deleteNoun(appToolOf(block));
	// The trash keeps the item: it can be restored, so the button is not a red Delete.
	if (isTrashTool(appToolOf(block))) {
		return {
			title: __("Move to Trash"),
			consequence: __("FACO will move this to the trash in {0}", [blockApp(block)]),
			risk: amber(__("Moves to Trash")),
			primaryVerb: __("Move to Trash"),
			secondaryVerb: __("Keep it"),
		};
	}
	return {
		// The noun only: a label in the title would be the model's word for what gets deleted.
		title: noun ? DELETE_VERBS[noun]() : __("Delete"),
		consequence: __("FACO will delete this in your {0} account", [blockApp(block)]),
		risk: red(__("Can't be undone")),
		primaryVerb: noun ? DELETE_VERBS[noun]() : __("Delete"),
		secondaryVerb: __("Keep it"),
		destructive: true,
	};
}

function appGeneric(block) {
	return {
		title: appAction(block),
		consequence: __("FACO will do this in your {0} account", [blockApp(block)]),
		primaryVerb: toolVerb(appToolOf(block)).verb,
	};
}

function appEvent(block) {
	const { summary, title } = inputOf(block);
	const name = [summary, title].find(hasText);
	const { kind, verb } = toolVerb(appToolOf(block));
	if (kind === "create") {
		return {
			title: __("Add {0} to your calendar", [name]),
			consequence: __("FACO will add this to your {0}", [blockApp(block)]),
			primaryVerb: __("Add event"),
		};
	}
	if (kind === "update") {
		return {
			title: __("Change {0} in your calendar", [name]),
			consequence: __("FACO will change this event in {0}", [blockApp(block)]),
			primaryVerb: verb,
		};
	}
	return appGeneric(block);
}

// A presented tool's own words over the frame its verb gives (a delete's red button, an update's
// Save changes).
function appPresented(block) {
	const base = /^(delete|trash)_/i.test(appToolOf(block)) ? appDelete(block) : appGeneric(block);
	return { ...base, ...appPresentation(block).frame };
}

const APP_FRAMES = { message: appMessage, delete: appDelete, event: appEvent, app: appPresented };

function managedRisk(block) {
	if (approvalLevel(block) === "R3") return red(__("High impact"));
	return isCustomisationRisk(block) ? setupRisk() : null;
}

function changeRisk(input) {
	const records = documentCount(input);
	if (records > 1) return amber(__("Changes {0} records", [records]));
	const fields = new Set([...(isObject(input.data) ? Object.keys(input.data) : []), ...editedFields(input)]);
	if (!fields.size) return null;
	return amber(fields.size === 1 ? __("Changes 1 field") : __("Changes {0} fields", [fields.size]));
}

// "Change ToDo TD-1" (spec §5.4); a go-live or a check keeps approvalHeadline's own sentence.
function changeTitle(block) {
	const { doctype, name, docname } = flattenInput(inputOf(block));
	const id = name ?? docname;
	if (!hasText(doctype) || goesLiveFields(block.tool_name, block.input).length) return approvalHeadline(block);
	return id != null && id !== "" ? __("Change {0} {1}", [doctype, id]) : __("Change {0}", [doctype]);
}

function deleteVerb(input) {
	const doctype = flattenInput(input).doctype;
	const noun = hasText(doctype) ? doctype.trim().split(/\s+/).pop().toLowerCase() : "";
	return noun ? __("Delete {0}", [noun]) : __("Delete");
}

function managedFrame(block, preview) {
	if (isMessageTool(block.tool_name)) return facMessage(block, preview);
	const tool = baseToolName(block.tool_name);
	const input = inputOf(block);
	const r2 = approvalLevel(block) === "R2" ? reviewRisk() : null;
	if (tool === "delete_document") {
		return {
			risk: red(__("Can't be undone")),
			primaryVerb: deleteVerb(input),
			secondaryVerb: __("Keep it"),
			destructive: true,
		};
	}
	if (tool === "update_document" && !isValidateOnly(tool, input)) {
		return {
			title: changeTitle(block),
			risk: managedRisk(block) || changeRisk(input) || r2,
			primaryVerb: __("Save changes"),
		};
	}
	const submit = tool === "document_action" && String(input.action || "").trim().toLowerCase() === "submit";
	return { risk: managedRisk(block) || r2, primaryVerb: submit ? __("Submit") : __("Approve") };
}

/**
 * `{kind, title, consequence, app, risk, primaryVerb, secondaryVerb, destructive}` for an
 * approval block. `preview` is a FAC message tool's server preview, when the card has loaded it.
 */
export function frameFor(block, preview = null) {
	const kind = previewKind(block);
	const frame = {
		kind,
		title: approvalHeadline(block),
		consequence: writeLine(block),
		app: appOf(block),
		risk: null,
		primaryVerb: __("Approve"),
		secondaryVerb: __("Not now"),
		destructive: false,
	};
	if (isManaged(block) || isFacWrite(block)) return { ...frame, ...managedFrame(block, preview) };
	if (!appToolOf(block)) return frame;
	return { ...frame, ...(APP_FRAMES[kind] || appGeneric)(block) };
}

/** The "don't ask again" label: an app tool names its action and its app, as AR trusts it. */
export function trustLabelFor(block) {
	if (blockApp(block) && appToolOf(block)) {
		return __("Don't ask again for {0} in {1}", [humanToolName(appToolOf(block)), blockApp(block)]);
	}
	return trustLabel(block.tool_name);
}
