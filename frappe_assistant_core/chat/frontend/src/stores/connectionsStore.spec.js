import { beforeEach, describe, expect, it, vi } from "vitest";
import { setActivePinia, createPinia } from "pinia";

vi.mock("@/api/client", () => ({
	api: { connections: { list: vi.fn(), listConnectors: vi.fn() } },
}));

import { api } from "@/api/client";
import { useConnectionsStore } from "./connectionsStore";

const row = (over = {}) => ({
	server_name: "Acme",
	enabled: true,
	status: "Active",
	managed: false,
	...over,
});

const respond = (connections, ar_unreachable = false) =>
	api.connections.list.mockResolvedValue({ connections, ar_unreachable });

describe("connectionsStore", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		api.connections.list.mockReset();
	});

	it("invalidate() drops the cached connector catalog", async () => {
		// Production: the catalog is loaded by ConnectorCatalog/ConnectionsSettings on mount.
		api.connections.listConnectors.mockResolvedValue({ supported: true, connectors: [{ slug: "g" }] });
		const store = useConnectionsStore();
		await store.loadConnectors();
		expect(store.connectors).toHaveLength(1);
		store.invalidate();
		expect(store.connectors).toEqual([]);
	});

	it("load() twice fetches once; force fetches again", async () => {
		respond([row()]);
		const store = useConnectionsStore();
		await store.load();
		await store.load();
		expect(api.connections.list).toHaveBeenCalledTimes(1);
		await store.load({ force: true });
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	it("invalidate() makes the next load fetch again", async () => {
		respond([row()]);
		const store = useConnectionsStore();
		await store.load();
		store.invalidate();
		await store.load();
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	it("usable drops disabled and non-Active rows", async () => {
		respond([
			row({ server_name: "A" }),
			row({ server_name: "B", enabled: false }),
			row({ server_name: "C", status: "Token Expired" }),
		]);
		const store = useConnectionsStore();
		await store.load();
		expect(store.usable.map((r) => r.server_name)).toEqual(["A"]);
	});

	it("external drops managed rows; hasExternal follows", async () => {
		respond([row({ server_name: "Site", managed: true })]);
		const store = useConnectionsStore();
		await store.load();
		expect(store.external).toEqual([]);
		expect(store.hasExternal).toBe(false);
		await store.load({ force: true });
		respond([row({ server_name: "Site", managed: true }), row({ server_name: "Gh" })]);
		await store.load({ force: true });
		expect(store.external.map((r) => r.server_name)).toEqual(["Gh"]);
		expect(store.hasExternal).toBe(true);
	});

	it("withResources keeps unmeasured (null) and drops zero", async () => {
		respond([
			row({ server_name: "Null", resource_count: null }),
			row({ server_name: "Some", resource_count: 3 }),
			row({ server_name: "None", resource_count: 0 }),
			row({ server_name: "Absent" }),
		]);
		const store = useConnectionsStore();
		await store.load();
		expect(store.withResources.map((r) => r.server_name)).toEqual(["Null", "Some", "Absent"]);
	});

	it("byName finds a row by server_name", async () => {
		respond([row({ server_name: "Acme" })]);
		const store = useConnectionsStore();
		await store.load();
		expect(store.byName("Acme").server_name).toBe("Acme");
		expect(store.byName("Nope")).toBeUndefined();
	});

	it("a failed load sets loadError and keeps the previous rows", async () => {
		respond([row()]);
		const store = useConnectionsStore();
		await store.load();
		api.connections.list.mockRejectedValue(new Error("boom"));
		await store.load({ force: true });
		expect(store.loadError).toBe("boom");
		expect(store.connections).toHaveLength(1);
	});

	it("records ar_unreachable", async () => {
		respond([], true);
		const store = useConnectionsStore();
		await store.load();
		expect(store.arUnreachable).toBe(true);
	});
});

describe("connectionsStore races", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		api.connections.list.mockReset();
	});

	const deferred = () => {
		let resolve;
		const promise = new Promise((r) => (resolve = r));
		return { promise, resolve };
	};

	it("concurrent plain loads share one request", async () => {
		const d = deferred();
		api.connections.list.mockReturnValue(d.promise);
		const store = useConnectionsStore();
		const a = store.load();
		const b = store.load();
		d.resolve({ connections: [row()], ar_unreachable: false });
		await Promise.all([a, b]);
		expect(api.connections.list).toHaveBeenCalledTimes(1);
	});

	it("force during an in-flight load refetches and the newer result wins", async () => {
		const first = deferred();
		const second = deferred();
		api.connections.list.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		const store = useConnectionsStore();
		const a = store.load();
		const b = store.load({ force: true });
		expect(api.connections.list).toHaveBeenCalledTimes(2);
		second.resolve({ connections: [row({ server_name: "New" })], ar_unreachable: false });
		await b;
		first.resolve({ connections: [row({ server_name: "Old" })], ar_unreachable: false });
		await a;
		expect(store.connections.map((r) => r.server_name)).toEqual(["New"]);
	});

	it("invalidate during an in-flight load discards its late result", async () => {
		const d = deferred();
		api.connections.list.mockReturnValueOnce(d.promise);
		const store = useConnectionsStore();
		const a = store.load();
		store.invalidate();
		d.resolve({ connections: [row()], ar_unreachable: false });
		await a;
		expect(store.loaded).toBe(false);
		respond([row()]);
		await store.load();
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	it("invalidate clears a previous loadError", async () => {
		api.connections.list.mockRejectedValue(new Error("boom"));
		const store = useConnectionsStore();
		await store.load();
		expect(store.loadError).toBe("boom");
		store.invalidate();
		expect(store.loadError).toBeNull();
	});
});

describe("connectionsStore load robustness", () => {
	beforeEach(() => {
		setActivePinia(createPinia());
		api.connections.list.mockReset();
	});

	it("a list() that throws synchronously sets loadError and leaves nothing in flight", async () => {
		api.connections.list.mockImplementation(() => {
			throw new Error("boom");
		});
		const store = useConnectionsStore();
		await store.load();
		expect(store.loadError).toBe("boom");
		expect(store.loading).toBe(false);
		respond([row()]);
		await store.load();
		expect(store.loaded).toBe(true);
		expect(api.connections.list).toHaveBeenCalledTimes(2);
	});

	it("loading is true while a request is in flight", async () => {
		let resolve;
		api.connections.list.mockReturnValue(new Promise((r) => (resolve = r)));
		const store = useConnectionsStore();
		const pending = store.load();
		expect(store.loading).toBe(true);
		resolve({ connections: [] });
		await pending;
		expect(store.loading).toBe(false);
	});
});

