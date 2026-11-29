import { beforeEach, describe, expect, it, vi } from "vitest";
import { createApp, defineComponent, h, nextTick, ref } from "vue";

vi.mock("@/api/client", () => {
	const api = { connections: { listResources: vi.fn() } };
	return { api, default: api };
});

import api from "@/api/client";
import { useResourceList } from "./useResourceAttach";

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
});
