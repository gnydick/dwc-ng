/**
 * RESET: put the Shaping screen back to what a fresh page load shows, and send
 * the machine NOTHING.
 *
 * Two rulings. Gabe, 2026-12-09, #254: "there should be a RESET button for the
 * screen to reset the state". Gabe, the same day, #278, after pressing it on a
 * screen that was not stuck ("reset button didn't do anything"): "Back to a
 * fresh screen: graphs, selected capture, step checkmarks and unsaved results
 * all cleared. Saved files on the SD card are kept." The second replaces what
 * #254 kept, which was anything measured.
 *
 * Its own module, and that is the mechanism rather than tidiness: this file is
 * handed the screen's session as four members and is handed no connector, so
 * the order of a reset is written in a place that has nothing to send with.
 *
 * @invariant reset-sends-nothing
 * @rung 6  choke-point — `resetScreen` is the whole of what RESET does (the
 *          service's `reset` is this call and nothing beside it), and what it
 *          can reach is `ScreenState`: the motion slot's reader and setter,
 *          `dropRun` and `restart`. No connector is a member, this module imports none,
 *          and a call to the connector's send is fenced out of this directory
 *          (test/shaping-motion-fence.test.ts), so a send has nothing to be
 *          written with here. test/machine-abort.test.ts drives the real
 *          service through a connector that records every call of every method
 *          and asserts the list is empty; test/shaping-reset.test.ts does the
 *          same on a connected machine whose card holds a results file, so a
 *          re-read of that file would be seen too
 * @why RESET is the button for a screen the operator no longer trusts. If it
 *      could move the machine it would not be safe to press in exactly the
 *      state it exists for
 * @debt the members are closures the service writes, so a send could still be
 *       smuggled in behind one of them — a new bypass route, which is what
 *       rung 6 fails to. Promote to 7 by handing this module the `Session`
 *       itself (util/epoch.ts), which has no connector to reach, in place of
 *       a `restart` closure
 *
 * @invariant reset-leaves-a-fresh-screen
 * @rung 6  choke-point, in two places that each have one route.
 *          The SERVICE's state: every signal in compose/shapingService.ts is
 *          made by its `Session` (util/epoch.ts) — the file does not import
 *          Solid's signal or store factory, which test/shaping-reset.test.ts
 *          scans for — and `Session.restart` puts every `signal` and `held`
 *          back to how it began in one statement. There is no list of things
 *          to clear, so there is no list for a new signal to be missing from.
 *          The CARDS' state: every Lab body is mounted by one loader
 *          (compose/cards.tsx `lazyShaping`) inside `ShapingSessionScope`,
 *          which is keyed on the session's generation. A RESET disposes every
 *          body and mounts it again, so a card's own signals and its charts
 *          are not cleared one by one — they are gone with the mount that
 *          owned them — and each new mount puts its card's scroll box back to
 *          the top. Measured on the mock (#278): all eight cards have the same
 *          text, controls, canvases and rects after RESET as after a reload
 * @why #254 wrote RESET as a list of seven setters. A list is what someone has
 *      to keep: it had no entry for the tool, the picked capture, the graphs
 *      or the unsaved results, and on a screen that was not stuck the button
 *      changed nothing the operator could see
 * @debt three routes round it, which is what rung 6 fails to. A signal made
 *       with `session.kept` outlives a RESET by declaration, and nothing
 *       checks the declaration is right. State held outside a signal (a cache,
 *       a flag) is restored only when someone writes its `session.held`. And a
 *       module-level variable in a card file belongs to no mount. Promote by
 *       building the service itself per session, so a restart is a new
 *       service: that needs the results-file mirror to move out of the
 *       service first, or every RESET would re-read the card
 */
import { type MotionState, stoppedShort } from "./motionRun.ts";

/**
 * The screen's session, as RESET may touch it.
 *
 * Four members, and what is NOT here is the point: the connector has none, and
 * neither has any single piece of state. A reset cannot clear one thing and
 * forget another, because it is not given things — it is given `restart`.
 *
 * What a restart leaves alone is what a fresh load would read again and find
 * the same: the card's results files as last loaded or saved, and the bytes of
 * capture files already downloaded. So the step checkmarks a SAVED result
 * earns are still there after RESET, as they are after a reload of the page.
 */
export type ScreenState = {
	/** Disarm every armed confirm (control/armed.ts). */
	readonly disarm: () => void;
	readonly motion: () => MotionState;
	/**
	 * Stop and let go of the run in flight: it sends nothing more, its reports
	 * no longer reach the screen and what it measured is not delivered. False
	 * when there was no run.
	 */
	readonly dropRun: () => boolean;
	/**
	 * Start the session again (util/epoch.ts `Session.restart`).
	 *
	 * Everything that was in flight before this call writes nowhere after it:
	 * a run's reports and its fit, an apply, a rank, a save, an ABORT's answer,
	 * a directory listing. And every piece of session state is as a fresh load
	 * starts it — the tool, the picks, the imports, the batch and the sweep
	 * whatever phase they were in, results nobody saved — with every card
	 * mounted anew.
	 */
	readonly restart: () => void;
	/** Written to the session after the restart. */
	readonly setMotion: (state: MotionState) => void;
};

/**
 * What it does, in order.
 *
 * A run still in flight is STOPPED, not left running: a run the screen has let
 * go of would go on moving the machine with nothing showing it, and a second
 * one could be started on top. Then the session is restarted, which is the
 * whole of "back to a fresh screen".
 *
 * One thing is then written that a fresh load does not show, and it is about
 * the machine rather than about the old session. Because RESET sends nothing,
 * a dropped run's restore does not go out. So when that run had already
 * touched the machine, the motion slot says so — an ENDED run, in the words an
 * aborted one uses. That state is not busy, so every step is free, and a second
 * RESET clears it like any other ended run. A run that had sent nothing leaves
 * nothing to say.
 *
 * Work in flight that is NOT a run — an apply, a rank, a save, a batch fit —
 * cannot be taken back either, so it is superseded: what it writes when it
 * ends reaches nothing on the screen, and it starts no further step. What it
 * already changed on the board is still recorded
 * (compose/shapingService.ts `a-board-effect-is-always-recorded`).
 */
export function resetScreen(state: ScreenState): void {
	state.disarm();
	const was = state.motion();
	const dropped = state.dropRun();
	// Before the one write below: what this reset writes must be the last word,
	// and a promise from before it that resolves a moment later must not get one.
	state.restart();
	// `stoppedShort` is the one reading of "what did stopping this run leave
	// behind": touched only for a run that had sent the machine something.
	// A slot that still shows an EARLIER run's ending (the new run has begun
	// and not yet reported) says nothing about the run dropped here.
	const left = dropped && was.kind !== "ended" ? stoppedShort(was, "reset") : null;
	if (left !== null && left.kind === "ended" && left.touched) state.setMotion(left);
}
