import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ParameterModal from "./ParameterModal.vue";

// GitHub's AssignCodingAgent prompt, as get_prompt_templates returns it from its MCP server.
const assign = {
	name: "GitHub:AssignCodingAgent",
	title: "AssignCodingAgent",
	server: "GitHub",
	arguments: [{ name: "repo", required: true, description: "The repository to assign tasks in (owner/repo)." }],
};

function open() {
	return mount(ParameterModal, { props: { isOpen: true, template: assign }, global: { stubs: { teleport: true } } });
}

describe("ParameterModal", () => {
	it("holds Use back until the value has the form its description asks for", async () => {
		const w = open();
		const input = () => w.get("#repo");
		await input().setValue("frappe_assistant_core");
		await w.get("form").trigger("submit");
		expect(w.emitted("submit")).toBeUndefined();
		expect(w.get(".field-error").text()).toBe("Use the form owner/repo");
		expect(input().attributes("aria-invalid")).toBe("true");

		await input().setValue("buildswithpaul/frappe_assistant_core");
		expect(w.find(".field-error").exists()).toBe(false);
		await w.get("form").trigger("submit");
		expect(w.emitted("submit")[0][0].arguments).toEqual({ repo: "buildswithpaul/frappe_assistant_core" });
	});

	it("says nothing while the person is still typing", async () => {
		const w = open();
		await w.get("#repo").setValue("frappe");
		expect(w.find(".field-error").exists()).toBe(false);
		await w.get("#repo").trigger("blur");
		expect(w.find(".field-error").exists()).toBe(true);
	});
});
