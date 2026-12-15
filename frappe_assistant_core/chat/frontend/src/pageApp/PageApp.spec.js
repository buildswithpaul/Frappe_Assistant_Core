import { flushPromises, mount } from "@vue/test-utils";
import { computed, ref } from "vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// get_page's response for a page the viewer may open (api/fac_page.py get_page).
const getPage = vi.fn();
vi.mock("@/api/domains/facPage", () => ({ facPage: { getPage: (...a) => getPage(...a) } }));
// The real session check, so a 401 is told apart the way _core tells it apart.
vi.mock("@/api/_core", async (actual) => ({ ...(await actual()), baseCall: vi.fn(), getCall: vi.fn() }));

const installState = { prompt: ref(false), ios: ref(false), standalone: ref(false) };
const promptInstall = vi.fn();
vi.mock("@/composables/usePwaInstall", () => ({
	isStandalone: () => installState.standalone.value,
	usePwaInstall: () => ({
		canInstall: computed(() => !installState.standalone.value && (installState.prompt.value || installState.ios.value)),
		needsInstructions: computed(() => installState.ios.value && !installState.prompt.value),
		promptInstall,
	}),
}));

import PageView from "@/components/chat/pages/PageView.vue";
import { usePagePanel } from "@/composables/usePagePanel";
import PageApp from "./PageApp.vue";

const BOOT = { kind: "page", name: "monday-review", user: "avery@example.com", theme: "light", desk_url: "/app/fac-pages/monday-review" };

const page = (extra = {}) => ({
	title: "Monday review",
	html: '<div class="mk-card">Review</div>',
	script: "",
	style: "",
	draft: false,
	visibility: "Shared", runs_in: "realm",
	owner_is_me: false,
	...extra,
});

let wrapper;
async function mountApp(stubs = {}) {
	wrapper = mount(PageApp, { props: { boot: BOOT }, attachTo: document.body, global: { stubs } });
	await flushPromises();
	return wrapper;
}

// Frappe sets user_id at login and deletes it when the session ends (frappe/auth.py clear_cookies).
const signedIn = (user = BOOT.user) => (document.cookie = `user_id=${encodeURIComponent(user)}; path=/`);
const signedOut = () => (document.cookie = "user_id=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/");

beforeEach(() => {
	signedIn();
	getPage.mockReset().mockResolvedValue(page());
	promptInstall.mockReset();
	installState.prompt.value = false;
	installState.ios.value = false;
	installState.standalone.value = false;
});
afterEach(() => {
	wrapper?.unmount();
	usePagePanel().close();
});

describe("PageApp", () => {
	it("shows the page with the viewer as user", async () => {
		const w = await mountApp();
		expect(getPage).toHaveBeenCalledWith("monday-review");
		const view = w.findComponent(PageView);
		expect(view.props("user")).toBe("avery@example.com");
		expect(view.props("pageName")).toBe("monday-review");
		expect(view.props("page").title).toBe("Monday review");
		expect(w.find(".page-app-title").text()).toBe("Monday review");
	});

	it("a refused page shows that it is no longer available, with a link to Desk", async () => {
		getPage.mockRejectedValue(Object.assign(new Error("You are not allowed to view this page."), { status: 403 }));
		const w = await mountApp();
		expect(w.findComponent(PageView).exists()).toBe(false);
		expect(w.text()).toContain("no longer available");
		expect(w.find("a.page-app-desk").attributes("href")).toBe("/app/fac-pages");
	});

	it("a refused marketplace page also says why", async () => {
		const reason = "This page was changed outside its marketplace pack and is not shown.";
		getPage.mockRejectedValue(Object.assign(new Error(reason), { userMessage: reason, status: 403 }));
		const w = await mountApp();
		expect(w.text()).toContain("no longer available");
		expect(w.find('[data-test="page-refusal"]').text()).toBe(reason);
	});

	// The allow buttons stay off for 700 ms after a prompt appears (PageWritePrompt).
	const armed = () => new Promise((resolve) => setTimeout(resolve, 720));

	it("a personal page's ask shows the write prompt and resolves with the answer", async () => {
		getPage.mockResolvedValue(page({ visibility: "Only me", runs_in: "frame", owner_is_me: true }));
		const w = await mountApp();
		const answer = w.findComponent(PageView).props("askUser")({
			message: "This page wants to update ToDo TD-1.",
			note: "",
			fields: [{ name: "status", value: "Closed" }],
			trustable: false,
			hiddenChars: false,
		});
		await flushPromises();
		expect(w.find(".page-write-prompt-message").text()).toBe("This page wants to update ToDo TD-1.");
		await armed();
		await w.find("[data-test=page-write-allow]").trigger("click");
		expect(await answer).toBe("once");
	});

	it("refresh reloads the page", async () => {
		const w = await mountApp();
		const first = w.findComponent(PageView).vm;
		getPage.mockResolvedValue(page({ title: "Monday review v2" }));
		await w.find("[data-test=page-app-refresh]").trigger("click");
		await flushPromises();
		expect(getPage).toHaveBeenCalledTimes(2);
		expect(w.findComponent(PageView).vm).not.toBe(first);
		expect(w.find(".page-app-title").text()).toBe("Monday review v2");
	});

	it("install shows while not installed and hides when standalone", async () => {
		installState.prompt.value = true;
		const w = await mountApp();
		await w.find("[data-test=page-app-install]").trigger("click");
		expect(promptInstall).toHaveBeenCalled();
		installState.standalone.value = true;
		await flushPromises();
		expect(w.find("[data-test=page-app-install]").exists()).toBe(false);
	});

	it("iPhone shows the Share steps instead of a button", async () => {
		installState.ios.value = true;
		const w = await mountApp();
		expect(w.find("[data-test=page-app-install]").exists()).toBe(false);
		expect(w.text()).toContain("Add to Home Screen");
		// In the row the steps took the title's room: a phone showed only its first letter.
		expect(w.find(".page-app-header-row").text()).not.toContain("Add to Home Screen");
	});

	it("a page that needs Desk says so, with a link to the page in Desk", async () => {
		const w = await mountApp();
		w.findComponent(PageView).vm.$emit("unsupported", "frappe.ui.form");
		await flushPromises();
		expect(w.text()).toContain("This page uses parts of Desk this app can't run.");
		expect(w.find("a.page-app-open-desk").attributes("href")).toBe("/app/fac-pages/monday-review");
	});

	// After the first expired call Frappe has cleared the cookies; later calls are a Guest's 403.
	it("a refusal after the login ended goes to log in, not to 'no longer available'", async () => {
		const assign = vi.fn();
		vi.stubGlobal("location", { pathname: "/fac-app/page/monday-review/app", assign });
		signedOut();
		getPage.mockRejectedValue(Object.assign(new Error("Not permitted"), { status: 403 }));
		const w = await mountApp();
		expect(assign).toHaveBeenCalledWith("/login?redirect-to=%2Ffac-app%2Fpage%2Fmonday-review%2Fapp");
		expect(w.text()).not.toContain("no longer available");
		vi.unstubAllGlobals();
	});

	it("a page call that fails after the login ended goes to log in", async () => {
		const assign = vi.fn();
		vi.stubGlobal("location", { pathname: "/fac-app/page/monday-review/app", assign });
		const w = await mountApp();
		signedOut();
		w.findComponent(PageView).vm.$emit("error", Object.assign(new Error("Not permitted"), { status: 403 }));
		await flushPromises();
		expect(assign).toHaveBeenCalledWith("/login?redirect-to=%2Ffac-app%2Fpage%2Fmonday-review%2Fapp");
		vi.unstubAllGlobals();
	});

	it("an expired session goes to log in and back", async () => {
		const assign = vi.fn();
		vi.stubGlobal("location", { pathname: "/fac-app/page/monday-review/app", assign });
		getPage.mockRejectedValue(Object.assign(new Error("Your session has expired."), { status: 401 }));
		await mountApp();
		expect(assign).toHaveBeenCalledWith("/login?redirect-to=%2Ffac-app%2Fpage%2Fmonday-review%2Fapp");
		vi.unstubAllGlobals();
	});

	it("a page app can be presented", async () => {
		getPage.mockResolvedValue(page({ html: '<section class="mk-section" data-title="Plan">Plan</section>' }));
		const w = await mountApp();
		await w.find("[data-test=page-app-present]").trigger("click");
		await flushPromises();
		expect(document.querySelector(".fac-present-bar .fac-present-where").textContent).toBe("1 / 1 · Plan");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await flushPromises();
	});

	it("a personal page app presents through its frame, and the frame's keys move it", async () => {
		getPage.mockResolvedValue(page({ visibility: "Only me", runs_in: "frame", owner_is_me: true }));
		// The frame presents its own sections (pageFrame/runtime.js); this stands in for its answers.
		let index = 0;
		const present = vi.fn(async (command, i) => {
			if (command === "start") index = 0;
			if (command === "show") index = i;
			return { index, count: 2, titles: ["Plan", "Risks"] };
		});
		let emitKey;
		const PageFrame = {
			emits: ["present-key"],
			setup(_, { emit, expose }) {
				emitKey = (action) => emit("present-key", action);
				expose({ present, errors: () => [], shown: () => null });
				return () => null;
			},
		};
		const w = await mountApp({ PageFrame });
		await w.find("[data-test=page-app-present]").trigger("click");
		await flushPromises();
		expect(present).toHaveBeenCalledWith("start");
		const where = () => document.querySelector(".fac-present-bar .fac-present-where").textContent;
		expect(where()).toBe("1 / 2 · Plan");
		emitKey("next");
		await flushPromises();
		expect(present).toHaveBeenCalledWith("show", 1);
		expect(where()).toBe("2 / 2 · Risks");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		await flushPromises();
		expect(present).toHaveBeenCalledWith("stop");
	});
});
