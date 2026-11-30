import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref } from "vue";

vi.mock("@/api/client", () => {
	const api = { connections: { listResources: vi.fn(), readResource: vi.fn() } };
	return { api, default: api };
});

import api from "@/api/client";
import { useToast } from "@/composables/useToast";
import { resourceDisplayName, resourceToFile, useResourceAttach, useResourceList } from "./useResourceAttach";

const flush = async () => {
	for (let i = 0; i < 5; i++) await nextTick();
	await Promise.resolve();
};
const deferred = () => {
	let resolve;
	const promise = new Promise((r) => (resolve = r));
	return { promise, resolve };
};
const page = (uri, next_cursor = null) => ({ supported: true, resources: [{ uri }], next_cursor });

// Mounted so the composable's watch and unmount hooks run as they do in a component.
function mountList(server) {
	let list;
	const app = createApp(
		defineComponent({
			setup() {
				list = useResourceList(server);
				return () => h("div");
			},
		})
	);
	app.mount(document.createElement("div"));
	return { list, app };
}

describe("useResourceList", () => {
	beforeEach(() => api.connections.listResources.mockReset());

	it("resets and reloads on a server switch, ignoring the old server's in-flight response", async () => {
		const server = ref("A");
		const slow = deferred();
		api.connections.listResources.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(page("b://1"));
		const { list } = mountList(server);
		list.load();
		server.value = "B";
		await flush();
		slow.resolve(page("a://1", "a-cursor"));
		await flush();
		expect(api.connections.listResources).toHaveBeenLastCalledWith("B", { cursor: null, query: null });
		expect(list.items.value.map((r) => r.uri)).toEqual(["b://1"]);
		expect(list.nextCursor.value).toBe(null);
	});

	it("never sends one server's cursor to another", async () => {
		const server = ref("A");
		api.connections.listResources.mockResolvedValueOnce(page("a://1", "a-cursor")).mockResolvedValueOnce(page("b://1"));
		const { list } = mountList(server);
		await list.load();
		server.value = "B";
		await flush();
		await list.loadMore();
		const cursors = api.connections.listResources.mock.calls.map(([, opts]) => opts.cursor);
		expect(cursors).not.toContain("a-cursor");
	});

	it("clears the search text on a server switch", async () => {
		const server = ref("A");
		api.connections.listResources.mockResolvedValue(page("x://1"));
		const { list } = mountList(server);
		list.search("plan");
		server.value = "B";
		await flush();
		expect(list.query.value).toBe("");
		expect(api.connections.listResources).toHaveBeenLastCalledWith("B", { cursor: null, query: null });
	});

	it("ignores a response that lands after unmount", async () => {
		const slow = deferred();
		api.connections.listResources.mockReturnValueOnce(slow.promise);
		const { list, app } = mountList("A");
		list.load();
		app.unmount();
		slow.resolve(page("a://1"));
		await flush();
		expect(list.items.value).toEqual([]);
	});

	it("lists a row once when Load more repeats it", async () => {
		// AR prefixes each listed uri with its server (AR api/resources.py:132); a server
		// whose pages overlap repeats a row across pages.
		const plan = { uri: "Notion:n://p/plan", original_uri: "n://p/plan", server: "Notion" };
		const roadmap = { uri: "Notion:n://p/roadmap", original_uri: "n://p/roadmap", server: "Notion" };
		api.connections.listResources
			.mockResolvedValueOnce({ supported: true, resources: [plan], next_cursor: "c2", error: null })
			.mockResolvedValueOnce({ supported: true, resources: [plan, roadmap], next_cursor: null, error: null });
		const { list } = mountList("Notion");
		await list.load();
		await list.loadMore();
		expect(list.items.value.map((r) => r.uri)).toEqual([plan.uri, roadmap.uri]);
	});

	it("surfaces AR's in-band failure as the error, with reconnect when that fixes it", async () => {
		// FAC's list_connection_resources proxy shape for AR's 200 OAuth failure
		// ({error, error_code, action_required}, AR api/resources.py:174).
		api.connections.listResources.mockResolvedValue({
			supported: true,
			resources: [],
			next_cursor: null,
			error: "Refresh token expired",
			action_required: true,
		});
		const { list } = mountList("Notion");
		await list.load();
		expect([list.error.value, list.reconnect.value]).toEqual(["Refresh token expired", true]);
	});
});

// jsdom's File has no text().
const readText = (file) =>
	new Promise((resolve) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result);
		reader.readAsText(file);
	});

// 1x1 transparent PNG, 70 bytes once decoded.
const PNG_BASE64 =
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

describe("resourceToFile", () => {
	it("turns a text resource into a file of its name and type", async () => {
		const file = resourceToFile({ text: "# Hi", file_name: "Plan.md", mime_type: "text/markdown" });
		expect(file).toBeInstanceOf(File);
		expect(file.name).toBe("Plan.md");
		expect(file.type).toBe("text/markdown");
		expect(await readText(file)).toBe("# Hi");
	});

	it("decodes an image blob to its bytes", () => {
		const file = resourceToFile({ blob: PNG_BASE64, file_name: "logo.png", mime_type: "image/png" });
		expect(file.name).toBe("logo.png");
		expect(file.type).toBe("image/png");
		expect(file.size).toBe(70);
	});

	it("says it couldn't attach when the image data is not base64", () => {
		// atob throws InvalidCharacterError, whose own message means nothing to a user.
		expect(() => resourceToFile({ blob: "not base64!", file_name: "a.png", mime_type: "image/png" })).toThrow(
			"Couldn't attach that resource."
		);
	});

	it("throws the server's reason for a refused resource", () => {
		expect(() => resourceToFile({ refused: "Too large" })).toThrow("Too large");
	});

	it("throws when the connection cannot read resources", () => {
		expect(() => resourceToFile({ supported: false })).toThrow();
	});
});

describe("resourceDisplayName", () => {
	it("prefers the name and falls back to the URI's last segment", () => {
		expect(resourceDisplayName({ name: "Plan", uri: "n://p/1" })).toBe("Plan");
		expect(resourceDisplayName({ uri: "notion://pages/roadmap" })).toBe("roadmap");
	});
});

describe("useResourceAttach", () => {
	const { toasts } = useToast();
	beforeEach(() => {
		api.connections.readResource.mockReset();
		toasts.value = [];
	});

	it("reads the resource and hands the file to addFiles once", async () => {
		api.connections.readResource.mockResolvedValue({
			supported: true,
			text: "# Hi",
			file_name: "Plan.md",
			mime_type: "text/markdown",
		});
		const addFiles = vi.fn();
		const ok = await useResourceAttach({ addFiles }).attach("Notion", "n://p/1", "Plan");
		expect(ok).toBe(true);
		expect(api.connections.readResource).toHaveBeenCalledWith("Notion", "n://p/1", "Plan");
		expect(addFiles).toHaveBeenCalledTimes(1);
		const [[files]] = addFiles.mock.calls;
		expect(files).toHaveLength(1);
		expect(files[0].name).toBe("Plan.md");
	});

	it("shows a refusal as a toast and adds nothing", async () => {
		api.connections.readResource.mockResolvedValue({ supported: true, refused: "Too large" });
		const addFiles = vi.fn();
		const ok = await useResourceAttach({ addFiles }).attach("Notion", "n://p/1");
		expect(ok).toBe(false);
		expect(addFiles).not.toHaveBeenCalled();
		expect(toasts.value.map((t) => t.message)).toEqual(["Too large"]);
	});

	it("shows a failed read as a toast and adds nothing", async () => {
		api.connections.readResource.mockRejectedValue(new Error("Network down"));
		const addFiles = vi.fn();
		expect(await useResourceAttach({ addFiles }).attach("Notion", "n://p/1")).toBe(false);
		expect(addFiles).not.toHaveBeenCalled();
		expect(toasts.value[0].message).toBe("Network down");
	});
});
