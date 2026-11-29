import { watch } from "vue";

const ATTACH_PARAMS = ["attach_server", "attach_uri", "attach_name"];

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
 * `?attach_server=&attach_uri=[&attach_name=]` attaches that resource. Each strips its
 * params first, so a refresh cannot run it again.
 */
export function useConnectionHandoff({ route, router, templateStore, useTemplate, attach, notify }) {
	function strip(params) {
		const query = { ...route.query };
		params.forEach((param) => (query[param] = undefined));
		router.replace({ path: route.path, query, hash: route.hash });
	}

	async function applyTemplate(name) {
		if (name === undefined) return;
		strip(["template"]);
		if (typeof name !== "string" || !name) return;
		await templatesSettled(templateStore);
		const template = templateStore.templates.find((t) => t.name === name);
		if (template) useTemplate(template);
		else notify("That prompt is no longer available");
	}

	function applyAttach([server, uri, name]) {
		if (server === undefined && uri === undefined) return;
		strip(ATTACH_PARAMS);
		if (typeof server !== "string" || typeof uri !== "string" || !server || !uri) return;
		attach(server, uri, typeof name === "string" && name ? name : null);
	}

	watch(() => route.query.template, applyTemplate, { immediate: true });
	watch(() => ATTACH_PARAMS.map((param) => route.query[param]), applyAttach, { immediate: true });
}
