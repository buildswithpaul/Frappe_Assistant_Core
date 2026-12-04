import { onBeforeUnmount, watch } from "vue";
import { useResourceAttach } from "@/composables/useResourceAttach";
import { __ } from "@/utils/i18n";

const HANDOFF_PARAMS = ["template", "attach_server", "attach_uri", "attach_name"];

const param = (value) => (typeof value === "string" && value ? value : null);

function templatesSettled(templateStore) {
	// loadTemplates sets isLoading before its first await, so the wait below sees it.
	if (!templateStore.templates.length) templateStore.loadTemplates();
	if (!templateStore.isLoading) return Promise.resolve();
	return new Promise((resolve) => {
		const stop = watch(
			() => templateStore.isLoading,
			(loading) => {
				if (loading) return;
				stop();
				resolve();
			}
		);
	});
}

/**
 * Hand-offs from a connection's detail view into a new chat. `?template=<name>`
 * starts that prompt template (`?prompt=` stays usePromptFromRoute's literal text);
 * `?attach_server=&attach_uri=[&attach_name=]` attaches that resource. The params are
 * always stripped, so a refresh cannot run them again, but act only on a new chat, as
 * `?prompt=` does: an existing conversation's draft is not theirs to fill.
 *
 * A resource still being read, or waiting for the composer to render, is dropped when
 * this view unmounts or the conversation changes: it belongs to the chat that asked.
 */
export function useConnectionHandoff({
	route,
	router,
	templateStore,
	useTemplate,
	isNewChat,
	handToComposer,
	notify,
}) {
	let generation = 0;
	let cancels = [];

	function dropPendingAttachments() {
		generation++;
		cancels.forEach((cancel) => cancel());
		cancels = [];
	}

	// Files reach the composer only while the hand-off that read them is still current.
	function addFilesForThisChat() {
		const mine = generation;
		return (files) => {
			if (mine === generation) cancels.push(handToComposer(files));
		};
	}

	async function applyTemplate(name) {
		await templatesSettled(templateStore);
		const template = templateStore.templates.find((t) => t.name === name);
		if (template) useTemplate(template);
		else notify(__("That prompt is no longer available"));
	}

	function apply(values) {
		const present = HANDOFF_PARAMS.filter((_, i) => values[i] !== undefined);
		if (!present.length) return;
		const query = { ...route.query };
		present.forEach((key) => (query[key] = undefined));
		router.replace({ path: route.path, query, hash: route.hash });
		if (!isNewChat()) return;

		const [template, server, uri, name] = values.map(param);
		if (template) applyTemplate(template);
		if (server && uri) {
			useResourceAttach({ addFiles: addFilesForThisChat() }).attach(server, uri, name);
		}
	}

	watch(() => HANDOFF_PARAMS.map((key) => route.query[key]), apply, { immediate: true });
	watch(() => route.params.sessionId, dropPendingAttachments);
	onBeforeUnmount(dropPendingAttachments);
}
