import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../_core", () => ({ baseCall: vi.fn(), getCall: vi.fn() }));

import { baseCall, getCall } from "../_core";
import { marketplace } from "./marketplace";

const BASE = "frappe_assistant_core.marketplace.api";

// The store's specs mock this module, so only these assertions tie it to the endpoints' names.
describe("marketplace api", () => {
	beforeEach(() => vi.clearAllMocks());

	it("installs with the previewed commit and the roles per page", () => {
		marketplace.installPack("p1", "c1", { board: ["Sales User"] });
		expect(baseCall).toHaveBeenCalledWith(`${BASE}.install_pack`, {
			pack: "p1",
			expected_commit: "c1",
			page_roles: { board: ["Sales User"] },
		});
	});

	it("updates and rolls back with the confirmed commit", () => {
		marketplace.updatePack("IP-1", "c2");
		marketplace.rollbackPack("IP-1", "c1");
		expect(baseCall).toHaveBeenCalledWith(`${BASE}.update_pack`, { installed: "IP-1", confirmed_commit: "c2" });
		expect(baseCall).toHaveBeenCalledWith(`${BASE}.rollback_pack`, { installed: "IP-1", confirmed_commit: "c1" });
	});

	it("reads the packs FAC Cloud could not install over GET", () => {
		marketplace.skippedArPacks();
		expect(getCall).toHaveBeenCalledWith(`${BASE}.skipped_ar_packs`);
	});

	it("reads the catalogue and an installed pack over GET", () => {
		marketplace.listPacks({ repo: "r1", kind: "pages" });
		marketplace.installedPack("IP-1");
		expect(getCall).toHaveBeenCalledWith(`${BASE}.list_packs`, { repo: "r1", kind: "pages" });
		expect(getCall).toHaveBeenCalledWith(`${BASE}.installed_pack`, { installed: "IP-1" });
	});

	it("names the record to copy by doctype and name", () => {
		marketplace.makeLocalCopy("FAC Skill", "SK-1");
		expect(baseCall).toHaveBeenCalledWith(`${BASE}.make_local_copy`, { doctype: "FAC Skill", name: "SK-1" });
	});
});
