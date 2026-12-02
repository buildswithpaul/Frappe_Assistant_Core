import { nextTick, watch } from "vue";

// A step change unmounts the footer button that was pressed, which would drop focus to <body> and
// leave a screen reader silent. After every change of `state` (not first open, where DrawerShell
// focuses the panel) focus goes to the new step's [data-step-heading], else to the panel's title.
//   state       the ref holding the current step's state
//   shell       the ref of the DrawerShell component
//   titleId     the id of the heading the panel is labelled by
//   isClosed    () => boolean; a panel already dismissed leaves focus where the page put it
//   skip        (next) => boolean; states whose own alert speaks for itself (a failed resume)
// A panel that goes from `loading` to Review or Done has been opened by a sign-in's return from the
// vendor, with no button pressed: nothing was unmounted under focus, which DrawerShell put on the
// panel, so it stays there (a programmatic focus on the lead would draw a ring round it).
// Returns focusStep, for a caller whose step stays put but whose focused control went (Try again).
export function useStepFocus({ state, shell, titleId, isClosed, skip = () => false }) {
	async function focusStep() {
		await nextTick();
		if (isClosed()) return;
		const heading = shell.value?.$el.querySelector("[data-step-heading]");
		(heading || document.getElementById(titleId))?.focus();
	}

	watch(state, (next, previous) => {
		const resumed = previous === "loading" && (next === "review" || next === "added");
		if (!resumed && !skip(next)) focusStep();
	});

	return { focusStep };
}
