const TAP_MS = 8;

/**
 * A short tick under the finger for actions that commit something (sending a
 * message, a drawer snapping open), as native apps give. Touch devices only:
 * a laptop with a vibration API has no finger to feel it. iOS has no web
 * vibration, so there this is a no-op.
 *
 * @param {{ nav?: Navigator, win?: Window }} [env] injectable for tests
 */
export function hapticTap({ nav = globalThis.navigator, win = globalThis.window } = {}) {
	if (typeof nav?.vibrate !== "function") return;
	if (!win?.matchMedia?.("(pointer: coarse)").matches) return;
	try {
		nav.vibrate(TAP_MS);
	} catch {
		// Blocked before the first user gesture; a missing tick is harmless.
	}
}
