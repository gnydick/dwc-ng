/**
 * RESET: put the Shaping screen's run state back to the start, and send the
 * machine NOTHING (Gabe, 2026-12-09, #254: "there should be a RESET button for
 * the screen to reset the state").
 *
 * For a screen that has stranded itself — a run that will never report again, a
 * confirm left armed, an action stuck on "working". After it, every step's
 * readiness is the service's `gate()` again, which is a fresh read of the live
 * object model.
 *
 * Its own module, and that is the mechanism rather than tidiness: this file is
 * handed the screen's state as a set of readers and setters and is handed no
 * connector, so the order of a reset is written in a place that has nothing to
 * send with.
 *
 * @invariant reset-sends-nothing
 * @rung 6  choke-point — `resetScreen` is the whole of what RESET does (the
 *          service's `reset` is this call and nothing beside it), and what it
 *          can reach is `ScreenState`: readers and setters of signals,
 *          `dropRun` and `supersede`. No connector is a member, this module imports none,
 *          and a call to the connector's send is fenced out of this directory
 *          (test/shaping-motion-fence.test.ts), so a send has nothing to be
 *          written with here. test/machine-abort.test.ts drives the real
 *          service through a connector that records every call of every method
 *          and asserts the list is empty
 * @why RESET is the button for a screen the operator no longer trusts. If it
 *      could move the machine it would not be safe to press in exactly the
 *      state it exists for
 * @debt the members are closures the service writes, so a send could still be
 *       smuggled in behind one of them — a new bypass route, which is what
 *       rung 6 fails to. Promote to 7 by making the members the Solid setters
 *       themselves (typed as `Setter<T>`), so there is no closure to hide one in
 */
import { type MotionState, stoppedShort } from "./motionRun.ts";

/**
 * The screen's run state, as RESET may touch it.
 *
 * What is here is session state and only that. What is NOT here is the point:
 * the results store, the capture caches, the tool, the selections, the settings
 * and the connector have no member, so a reset cannot reach them.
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
	 * Everything that was in flight before this call writes nowhere after it:
	 * a run's reports and its fit, an apply, a rank, a save, an ABORT's answer
	 * (util/epoch.ts). The setters below write to the generation after it.
	 */
	readonly supersede: () => void;
	readonly setMotion: (state: MotionState) => void;
	readonly setAbortIdle: () => void;
	readonly setApplyIdle: () => void;
	readonly setRankingOff: () => void;
	/** The batch phase back to idle — unless it holds a fitted measurement. */
	readonly clearBatchPhase: () => void;
	/** The sweep phase back to idle — unless it holds a built sweep. */
	readonly clearSweepPhase: () => void;
	readonly clearProblem: () => void;
};

/**
 * What it clears, and what it keeps.
 *
 * Cleared: the armed confirms, the motion slot, the abort line, the apply
 * state, the ranking flag, the problem text, and the batch and sweep PHASES.
 * Kept: anything measured. A batch that is fitted and a sweep that is built are
 * results the operator has not saved yet, and losing them to a button meant to
 * un-stick the screen would cost a run on the machine.
 *
 * A run still in flight is STOPPED, not left running: a run the screen has let
 * go of would go on moving the machine with nothing showing it, and a second
 * one could be started on top. Because RESET sends nothing, that run's restore
 * does not go out. So when it had already touched the machine, the motion slot
 * is left saying so — an ENDED run, in the words an aborted one uses — rather
 * than going straight to idle. That state is not busy, so every step is free
 * again, and a second RESET clears it like any other ended run. A run that had
 * sent nothing leaves nothing to say, and goes to idle.
 *
 * Work in flight that is NOT a run — an apply, a rank, a save, a batch fit —
 * cannot be taken back either, so it is superseded: what it writes when it
 * ends reaches nothing, and it starts no further step.
 */
export function resetScreen(state: ScreenState): void {
	state.disarm();
	const was = state.motion();
	const dropped = state.dropRun();
	// Before any setter: what this reset writes must be the last word, and a
	// promise from before it that resolves a moment later must not get one.
	state.supersede();
	// `stoppedShort` is the one reading of "what did stopping this run leave
	// behind": touched only for a run that had sent the machine something.
	// A slot that still shows an EARLIER run's ending (the new run has begun
	// and not yet reported) says nothing about the run dropped here.
	const left = dropped && was.kind !== "ended" ? stoppedShort(was, "reset") : null;
	state.setMotion(left !== null && left.kind === "ended" && left.touched ? left : { kind: "idle" });
	state.setAbortIdle();
	state.setApplyIdle();
	state.setRankingOff();
	state.clearBatchPhase();
	state.clearSweepPhase();
	state.clearProblem();
}
