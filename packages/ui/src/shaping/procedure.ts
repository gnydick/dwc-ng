/**
 * The plan a shaping run executes, and the only object that can hold one.
 *
 * A `Plan` is what the operator asked for: a ring, a speed sweep, or a verify
 * pass with a candidate shaper applied. A `Procedure` is what the machine will
 * actually be sent — a fixed list of steps, each carrying the position the
 * carriage must already be at, plus the restore: the tool the run found on the
 * carriage, and — for a verify only — the shaper it found. A ring and a sweep
 * leave shaping OFF (#258). Turning the first into the second is the one place
 * every refusal is decided.
 *
 * No position-set command appears here or anywhere under `src/shaping/`: the
 * carriage's whereabouts are read from the object model and the plan is
 * refused when they do not match, never corrected by telling the firmware
 * where it is. Every G-code string comes from a `cmd.*` builder in
 * control/commands.ts; this file formats none of its own.
 */

import type { ConnectorReads, ConnectorWrites, GcodeCommand } from "@dwc-ng/connector";
import { cmd } from "../control/commands.ts";
import type { SendStop } from "../control/machineAbort.ts";
import type { Envelope, ShapingConfig } from "../config/types.ts";
import type { ObjectModel, Shaping } from "../om/types.ts";
import { LEAD_IN_S, parseCapture } from "./engine/capture.ts";
import { SHAPER_TYPES, type ShaperSpec, type ShaperType } from "./engine/shapers.ts";
import { DECAY_FLOOR, FIT_DEFAULTS } from "./engine/fit.ts";
import { hz, mm, mmPerS, seconds, type Hz, type Mm, type MmPerS, type MmPerS2, type Seconds } from "./engine/units.ts";
import type { Conditions } from "./evidence/evidence.ts";
import { planarPosition, Preconditions, type Point, type Refusal, type RunPrior } from "./preconditions.ts";
import { type AccelTarget, accelLabel, accelerometerOf } from "./accelPresence.ts";
import { ACCEL_DIR } from "./captures.ts";

/** A `Preconditions` read longer ago than this is refused as `stale`. One
 *  status poll is 1 s at the connector's slowest cadence; two is the window in
 *  which the model still describes the machine in front of the operator. */
const STALE_MS = 2000;

/** Held still after the positioning move so its own ringing has died before the
 *  capture is armed. Seven time constants of the slowest mode this machine has
 *  shown (18 Hz at zeta 0.127, tau = 70 ms). */
const SETTLE_MS = 500;

/**
 * How long one code of a tool-change step may keep the transport busy.
 *
 * A tool change is the longest single thing this lab asks for: `tfree`,
 * `tpre`, the dock cycle and `tpost` — which typically ends in an `M116` that
 * waits for the new head to reach temperature (reference/duet-gcode.md, T,
 * step 6). None of that fits the flat {@link SEND_FLOOR_MS} per-request
 * budget, and it far exceeds the 5 s window that already forced `M400`,
 * `M956` and `G1` apart.
 *
 * @debt this is a DECLARED CEILING, not a measurement: no tool change has been
 *       timed on Gabe's machine from this build, so what is claimed is only
 *       that a request is not abandoned before three minutes. Promote by
 *       timing a cold-tool pickup on the real changer and pinning the number
 *       that came back with the run it came from
 */
const TOOL_CHANGE_SEND_MS = 180_000;

/**
 * How long the step AFTER the arrival — the approach, with or without a tool
 * change in front of it — waits for the polled object model to show the
 * carriage at the plan's start.
 *
 * Two status polls at the connector's slowest cadence — the same window
 * {@link STALE_MS} is derived from, for the same reason: two polls is the
 * point past which the model would be describing a machine that is no longer
 * in front of the operator. The arrival is the only moving step in a run
 * with no capture wait behind it, so it is the only place a position check can
 * outrun the poll that would have satisfied it.
 */
const ARRIVAL_SETTLE_MS = 2_000;

/** How often the position check re-reads the model while a settle budget is
 *  running. Fast enough that an arrival costs at most this much, slow enough
 *  that a two-second budget is not twenty reads. */
const POSITION_POLL_MS = 250;

/**
 * M956's A parameter, the value the wiki labels "start at the deceleration
 * segment of the next move" (reference/duet-gcode.md, M956).
 *
 * THE NAME IS THE REQUEST, NOT THE RECORD. RRF 3.6.3 does not do what that
 * label says: for A2 it delivers the WHOLE move, exactly as for A1 - the arm,
 * the acceleration ramp, the cruise, the deceleration and the ring-down, all in
 * one file. Observed on the board 2026-08-22 and relied on in two places since:
 * `engine/capture.ts:110` locates the stop from the DATA because the trigger
 * time cannot, and mock-duet reproduces the same behaviour deliberately
 * (packages/mock-duet/src/accelerometer.ts:601-604). The whole sweep analysis
 * exists only because the cruise is in these files.
 *
 * The comment that used to sit here said the record begins "the instant the
 * ring-down begins", repeating the wiki instead of the firmware. That sentence
 * is what produced issue #55 - a ticket to go and find the missing cruise in
 * captures that had it all along - so it is worth being blunt: this constant
 * names an argument we send, and the only thing it says about the file that
 * comes back is that its first {@link LEAD_IN_S} seconds are the wait before
 * the carriage moves.
 *
 * The identifier carries the same trap the sentence did, since "TRIGGER ON
 * DECELERATION" reads as a claim about where the record starts. Renaming it is
 * held back from this change for one reason and no other: its single use site
 * was under concurrent edit when this was written (#78, GIT_82). Value and
 * behaviour are unchanged either way - A2 is what the run has always sent, and
 * what every capture in tools/accel/runs was taken with.
 */
const TRIGGER_ON_DECELERATION = 2;

/** Where RRF puts an M956 capture: the F parameter is a bare file name and the
 *  firmware chooses the directory (reference/duet-gcode.md, M956). Exported so
 *  the card that offers "import an existing capture" reads the same place the
 *  run writes to, rather than spelling the path a second time. */
export const CAPTURE_DIR = ACCEL_DIR;

/** How far the carriage may be from where a step expects it. Tight enough that
 *  a skipped step or a nudge shows up, loose enough to survive the rounding
 *  between what G1 asked for and what the model reports back. */
const POSITION_TOLERANCE_MM = 0.05;

/** How often to look for a capture file. The BUDGET is not here: it is derived
 *  per capture from the recording that capture will make (`captureTiming`),
 *  because a fixed budget is a false failure the moment a recording outlasts
 *  it. */
const CAPTURE_POLL_MS = 250;

/**
 * Out and back. A ring's return leg is a capture in its own right AND is what
 * puts the carriage where the next repeat starts, so a repeat is two captures
 * and there is no unmeasured move inside a run.
 */
const RING_DIRECTIONS = ["p", "m"] as const;

/**
 * The planar axes a fingerprint is built from. A measure run is one ring plan
 * per axis; a sweep exercises both from a shared origin.
 */
export const PLANAR_AXES = ["X", "Y"] as const;

/**
 * A plan describes MOTION and nothing about the recording.
 *
 * There is deliberately no `samples` here and no way to add one from outside:
 * how many accelerometer samples a pass needs is a consequence of how long that
 * pass takes and how long its ring-down lasts, both of which this file already
 * knows. A configured sample count is the same number stated twice — once as a
 * setting and once as a physical fact — and on 2026-08-23 they disagreed by 8×
 * across a speed sweep, so a 25 mm/s pass recorded 1.09 s of a 4.0 s move.
 * `captureTiming` is the one producer, and there is no field for a caller to
 * contradict it with.
 */
export type RingPlan = {
	readonly kind: "ring";
	readonly axis: "X" | "Y";
	readonly start: Point;
	readonly distMm: Mm;
	readonly speed: MmPerS;
	readonly repeats: number;
	readonly namePrefix: string;
};

export type SweepPlan = {
	readonly kind: "sweep";
	readonly start: Point;
	readonly distMm: Mm;
	readonly speeds: readonly MmPerS[];
	readonly namePrefix: string;
};

export type VerifyPlan = {
	readonly kind: "verify";
	readonly spec: ShaperSpec;
	readonly ring: RingPlan;
};

export type Plan = RingPlan | SweepPlan | VerifyPlan;

/**
 * One indivisible thing to send.
 *
 * `expectPosition` is where the carriage must ALREADY be when the step starts
 * — the run loop compares it against a fresh model read and fails the run on a
 * mismatch. It is not a target and nothing moves the machine to it.
 */
type Step = {
	readonly codes: readonly GcodeCommand[];
	/**
	 * The capture this step produces, if it produces one — the file name AND how
	 * long to wait for it, together in one optional field.
	 *
	 * One field rather than two, because "a step that records" and "a step that
	 * does not" are the only two states either half of this can be in. A separate
	 * `expectFile?` and `budgetMs?` would let a step say it records without
	 * saying for how long, and the answer that would then be reached for is a
	 * constant — which is the bug this whole module was rewritten to delete.
	 *
	 * The same field is why a step cannot say its codes are slow without saying
	 * why: `sendBudgetMs` lives in here beside the wait budget, so "a long step
	 * that records nothing" is not a shape this type can hold.
	 */
	readonly capture?: CaptureExpectation;
	readonly label: string;
	readonly expectPosition: Point;
	/**
	 * The per-call deadline every code in this step is sent with.
	 *
	 * It lived on {@link CaptureExpectation} until #51, under the argument that
	 * "a long step that records nothing" was not a shape this type should be
	 * able to hold. A tool change is exactly that shape: a dock cycle plus
	 * whatever `tfree`/`tpre`/`tpost` do, recording nothing, and far longer
	 * than the flat per-request budget. So the field moved up to the step,
	 * where every producer must state it — rather than being duplicated beside
	 * the capture one, which is the tripwire.
	 *
	 * PER STEP rather than per code, for the reason it always was: RRF executes
	 * queued codes in order and answers each request when its code runs, so any
	 * code in a step can be waiting on the whole of the work queued ahead of
	 * it. On 2026-08-23 the request that timed out was not the longest code, it
	 * was the one standing behind it.
	 *
	 * `undefined` is a real answer and not an omission: it means "the
	 * connector's own flat per-request budget", which is the right budget for a
	 * step that is one short code. The field is REQUIRED so that every producer
	 * has to give one of the two answers; restating the connector's number here
	 * would be that number written down twice.
	 */
	readonly sendBudgetMs: number | undefined;
	/**
	 * How long this step's `expectPosition` may take to APPEAR in the polled
	 * object model before the mismatch is treated as real.
	 *
	 * Zero for every step whose predecessor either did not move (the shaper
	 * statement) or spent seconds waiting for a capture file, by which time the
	 * poll has long since caught up. Above zero for two: the step after the
	 * arrival (the approach, with or without a tool change), which is the only
	 * moving step in the run with no capture wait behind it — without it the
	 * run would read a model still describing the carriage where it was found,
	 * or at the dock, and refuse a machine that had done everything right — and
	 * a later leg's own arrival, whose start is where the leg before it ended
	 * and whose proof that the model has caught up would otherwise be the
	 * timing of that leg's last capture wait and nothing else.
	 *
	 * A budget and not a sleep: the check is retried until the model agrees or
	 * the budget is spent, so a machine that arrived promptly costs nothing and
	 * one that never arrives still fails.
	 */
	readonly settleMs: number;
};

/**
 * What a recording step is waiting for: the name M956 will write, and the two
 * budgets derived from that same recording's length.
 *
 * `budgetMs` is how long the FILE is waited for after the codes have gone out.
 * Its sibling — how long one of those codes may keep the transport busy while
 * they are going out — used to live here too, and moved up to `Step` in #51
 * when a tool change turned out to be a long step that records nothing. The
 * two are still one derivation (`captureTiming`), so a change to either cannot
 * silently move the other.
 */
type CaptureExpectation = {
	readonly file: string;
	readonly budgetMs: number;
};

/**
 * A step as the CARDS see it: what it is called and what it will leave behind,
 * and deliberately not the commands that do it.
 *
 * This is the whole of the projection, because it is the whole of what the
 * screen needs. The progress strip names steps and counts them; the capture
 * card draws its map from `plannedSegments(plan)` — from the PLAN, which the
 * card built and already holds — so positions are not needed here, and the
 * G-code is behind `preview` as plain strings that no `sendCode` will accept.
 */
export type StepView = {
	readonly label: string;
	/** The capture this step will produce, when it produces one. */
	readonly expectFile?: string;
};

/**
 * What a run that reached its end did about the shaper.
 *
 * Two words and not a boolean, because they are two different machines to
 * print with (#258). `put-back` is a verify: the shaper the run found is on
 * the board again. `left-off` is a ring or a sweep: the run stated
 * `M593 P"none"` to measure the bare machine and sent no shaper after it, on
 * purpose — the operator applies a contender next (Gabe, 2026-12-09: "Stay
 * off, with a warning").
 */
export type ShaperAfterRun = "put-back" | "left-off";

/**
 * What a run tells its watcher.
 *
 * `restored` is the last thing a run that was followed to the end emits, and
 * it says what the restore did about the shaper. A run the consumer abandons
 * stops wherever it was and the restore still goes out — it just has nobody
 * left to tell.
 *
 * `done` and `failed` are not exclusive: a run can finish every step and THEN
 * fail to put the machine back. Those are two separate facts about the machine
 * and are reported as two events rather than collapsed into one verdict.
 */
export type ProcEvent =
	| { readonly kind: "step"; readonly index: number; readonly label: string }
	| { readonly kind: "capture"; readonly file: string; readonly csv: string }
	| { readonly kind: "restored"; readonly shaper: ShaperAfterRun }
	| { readonly kind: "done" }
	| { readonly kind: "failed"; readonly error: string };

/**
 * Everything a run needs from a connector and nothing else — a slice of the
 * real interfaces rather than a shape of its own, so the app hands `run` its
 * connector directly and there is no adapter in between to drift.
 */
export type RunConnector = Pick<ConnectorReads, "list" | "download"> & Pick<ConnectorWrites, "sendCode">;

/**
 * Seams, all optional. `sleep`/`now` exist so the capture budget can be
 * exercised in a test without the suite sleeping for ten seconds; `signal`
 * ends the run early when its screen goes away, and has to interrupt a poll
 * rather than wait one out. None of those three can skip the restore.
 *
 * `stop` is the one thing that can, and it is not a seam: it is the operator's
 * ABORT or RESET (control/machineAbort.ts, `only-an-operator-stop-skips-a-
 * restore`). Once it reads stopped this run sends NOTHING more — not the rest
 * of a step, not the next step, not the restore.
 */
export type RunOptions = {
	readonly signal?: AbortSignal;
	readonly stop?: SendStop;
	readonly sleep?: (ms: number) => Promise<void>;
	readonly now?: () => number;
};

export type PlanResult =
	| { readonly ok: true; readonly proc: Procedure }
	| { readonly ok: false; readonly refusal: Refusal };

/**
 * What a leg of a multi-leg run is planned from: the reading that authorises
 * it and the three things `plan` takes beside it. `runLegs` asks its caller for
 * one of these per leg, at the moment that leg is about to start, so the
 * reading is of the machine as the leg before left it
 * (`every-leg-is-gated-on-its-own-fresh-reading`, runner.ts).
 */
export type LegGate = {
	readonly pre: Preconditions;
	readonly cfg: ShapingConfig;
	readonly now: number;
	readonly rate: SampleRate;
};

/**
 * What a whole run tells its watcher: a leg's own events, plus the two things
 * only a run of several legs can say.
 *
 * `leg` is a leg that was PLANNED and is about to send; `refused` is a leg
 * `plan` declined. After a `refused` the run sends no further step, and the
 * restore of the legs that did run still goes out.
 */
export type RunEvent =
	| ProcEvent
	| { readonly kind: "leg"; readonly plan: Plan; readonly pre: Preconditions }
	| { readonly kind: "refused"; readonly refusal: Refusal };

/**
 * A planned run: steps, restore, and the reading they were planned from.
 *
 * @invariant shaping-motion-only-via-procedure
 * @rung 7  sole-constructor type — the constructor is `private` and the class
 *          carries a `#`-private field, so neither `new Procedure(...)` nor
 *          `{steps, restore, pre} as Procedure` compiles outside this file;
 *          the `#` name is what makes the class nominal, since every other
 *          member is public and would match structurally. The only static
 *          that hands one out is `plan`, and `planProcedure` is that same
 *          function object under the name the rest of the codebase calls it —
 *          one route, two names, not two routes. (`runLegs`, the other static,
 *          plans a run's later legs through the same private planner and
 *          keeps them to itself.) `plan` takes a `Preconditions`, which is itself
 *          obtainable only from a fresh object-model read, so a run cannot
 *          exist that was not gated on idle, homed, sensor-present and
 *          inside-the-box. The commands themselves live in `#steps` and
 *          `#restore`, whose names are unwritable outside this file, so no
 *          caller anywhere can obtain a `GcodeCommand` belonging to a
 *          procedure — the cards get `steps`, a projection carrying labels and
 *          capture names, and `preview`, plain `string`s that `sendCode` does
 *          not accept. `run` and `runLegs` are therefore the only routes from
 *          a plan to the machine — one private walk and one private `finally`
 *          under both — and the only two things they send are those two private
 *          fields, both built by the one planner: no corrective move, no re-plan, no
 *          second command source, so what reaches the machine is exactly what
 *          the refusals were evaluated against. The universal
 *          `x as unknown as T` escape is not counted against this rung
 * @why this is the feature's whole safety story. The lab sends 200 mm/s moves
 *      with nobody watching the axis, and the difference between a capture and
 *      a crash into the frame is whether those four facts were true at the
 *      moment of planning. A second way to build a run is a second place to
 *      forget one of them
 */
export class Procedure {
	/** When `plan` built this. Private so the class is nominal; the accessor is
	 *  the one reader, and the value is what makes `restore` datable to plan
	 *  time rather than to run time. */
	readonly #plannedAt: number;

	/**
	 * The steps, and the commands inside them. `#`-private, and that is the
	 * mechanism rather than a style choice: these are already-branded
	 * `GcodeCommand`s, so anything that could read them could send them, and
	 * sending them outside `run` would skip the restore. Outside this file the
	 * name cannot even be written. What the cards get instead is `steps`, a
	 * projection with no codes in it.
	 */
	readonly #steps: readonly Step[];

	/**
	 * The commands that put the machine back, and what they do about the
	 * shaper: a verify's prior shaper goes back; a ring and a sweep leave
	 * shaping off and say so (#258, `shaperAfter`). The tool goes back for
	 * all three when the run changed it, and the head goes back to where it
	 * was found for all three, tool change or none (#256).
	 *
	 * @invariant restore-is-structural
	 * @rung 7  sole-constructor type — this is a `#`-private field of a class
	 *          whose only constructor is private and whose only producer is
	 *          `plan`, which always computes it from the plan and the
	 *          `runPrior` its caller had to supply. There
	 *          is no setter, no optional argument and no code path that yields
	 *          a Procedure with an absent restore, so "was a restore
	 *          computed?" is not a question a run can be in the wrong answer
	 *          to. Whether it holds a shaper is not a choice either:
	 *          `shaperAfter` is total over the plan kinds with a `never`
	 *          arm, and the word the run reports (`ShaperAfterRun`) comes out
	 *          of the same arm as the codes, so a run cannot say "put back"
	 *          over a restore that holds no shaper. What the field holds is
	 *          fixed at plan time: recomputing it
	 *          later is not a thing the type offers. `#guarded` — the one
	 *          `try`/`finally` under both `run` and `runLegs` — sends the
	 *          restore of the last procedure it walked from its
	 *          `finally`, and sends it BEFORE yielding `restored`, so the
	 *          three ways a run can end early — a thrown send, a refused
	 *          position check, and a consumer that abandons the generator with
	 *          `break` or `.return()` — all send it; the last of
	 *          those works because the awaits complete before execution
	 *          suspends at that yield, whether or not anyone is still reading.
	 *          Nothing outside this file can reach these commands to send them
	 *          itself and skip the `finally`: `preview` renders them as plain
	 *          strings for display and `sendCode` will not take one.
	 *          ONE exit does not restore, and it is not one of those three: a
	 *          run the operator stopped with ABORT or RESET (#254). That is
	 *          decided by `opts.stop`, a `SendStop` only
	 *          control/machineAbort.ts can trip
	 *          (`only-an-operator-stop-skips-a-restore`), and such a run yields
	 *          no `restored`, so the screen reports the machine as not put back
	 * @why the machine's prior shaper and tool are knowable only BEFORE the
	 *      run changes them. A restore derived from live state after a verify pass would
	 *      faithfully re-apply the candidate under test and leave the operator
	 *      believing the machine was back to baseline — a wrong belief about a
	 *      setting that changes every subsequent print
	 * @note `runPrior` is a PARAMETER and not `pre.priorShaping`, and the
	 *      difference is a live bug in every multi-leg run. A Measure run is
	 *      two legs (runPlan.ts, one ring per axis), each its own Procedure
	 *      built from its own fresh `Preconditions.read` — and that read takes
	 *      the shaper off the POLLED object model, which the run's own codes
	 *      have been changing. Leg 1 states its shaper, the poll catches up
	 *      during leg 1's several seconds of captures, and leg 2 reads that
	 *      statement back as the thing to restore to: the CANDIDATE after a
	 *      verify leg, so an unproven shaper is left installed under
	 *      "the machine's shaper is back as it was found" (copy.ts), because
	 *      the restore was sent and sending it is all the screen can see.
	 *      (A baseline had the same bug with `none` until #258 stopped it
	 *      restoring a shaper at all.)
	 *      Making it an argument forces the caller to say WHICH reading it
	 *      means, and a run has exactly one to give: the one from before it
	 *      touched anything.
	 * @note the SHAPER, the TOOL and the head's POSITION are the whole of what this puts back, and the other thing
	 *      a run touches — the accelerometer — is deliberately absent rather
	 *      than forgotten (#43). RRF has no command that cancels an armed M956
	 *      (reference/duet-gcode.md, M956), so there is nothing this array could
	 *      hold that would disarm one; a restore that "covers everything the run
	 *      touched" cannot be written for the accelerometer, only for the
	 *      shaper. What covers the accelerometer instead is `cmd.captureMove`:
	 *      an arm and the move that consumes it are ONE command and one request,
	 *      so a run cannot end with a pending capture on the board and there is
	 *      no state left for a `finally` to undo. That is the stronger of the
	 *      two mechanisms and the reason the weaker one is not attempted here —
	 *      a cleanup built on a guess about what a second M956 does to a pending
	 *      one would be a remediation nobody had verified, on a machine.
	 */
	readonly #restore: Restore;

	/** The reading this was planned from — the run loop re-checks positions
	 *  against it rather than against anything it reads for itself. Carries no
	 *  commands, so it is handed out whole. */
	readonly pre: Preconditions;

	// Both projections are built ONCE, here, and handed out as the same frozen
	// arrays every time. Not an optimisation: a getter that allocated per read
	// would hand a Solid <For> a new array on every render and rebuild the
	// progress strip's rows on each poll. A procedure is immutable, so a value
	// derived at construction cannot drift from what it was derived from.
	readonly #stepViews: readonly StepView[];
	readonly #preview: readonly string[];

	private constructor(plannedAt: number, steps: readonly Step[], restore: Restore, pre: Preconditions) {
		this.#plannedAt = plannedAt;
		this.#steps = steps;
		this.#restore = restore;
		this.pre = pre;
		this.#stepViews = Object.freeze(steps.map((s) =>
			Object.freeze(s.capture === undefined ? { label: s.label } : { label: s.label, expectFile: s.capture.file }),
		));
		this.#preview = Object.freeze([...steps.flatMap((s) => s.codes.map(String)), ...restore.codes.map(String)]);
	}

	get plannedAt(): number {
		return this.#plannedAt;
	}

	/** What the run will do, for the screen: one entry per step, in order.
	 *  `steps.length` is the count a progress strip needs; the array position
	 *  is the `index` a `step` event reports. */
	get steps(): readonly StepView[] {
		return this.#stepViews;
	}

	/**
	 * Every command this run will send, in order, restore last — as PLAIN
	 * STRINGS, for a card that shows the operator what it is about to do
	 * before an armed confirm ("controls wear their G-code").
	 *
	 * Deliberately unbranded. A display value that could be fed back to
	 * `sendCode` would be the same hole as a public `#steps` wearing a
	 * different hat; a `string` is not a `GcodeCommand` and will not compile
	 * there.
	 */
	get preview(): readonly string[] {
		return this.#preview;
	}

	/**
	 * Send the steps, retrieve each capture, and send the restore.
	 *
	 * Three things this deliberately does NOT do. It does not correct a
	 * position: a carriage that is not where the plan expects ends the run,
	 * because moving it there would be this UI deciding where the machine
	 * ought to be. It does not assume a capture happened: a NAME IS NOT A
	 * CAPTURE — the board creates the file and then streams the samples into
	 * it, so the entry exists long before its contents do, and every one of
	 * `awaitCapture`'s three proofs has to line up before the file is read.
	 * And it does not treat a rejected request inside a capture step as a
	 * failure by itself — a long move can outlive the HTTP timeout while the
	 * board carries on perfectly well, so the evidence decides and the
	 * rejection is reported only if no capture ever arrives.
	 *
	 * `om` is called fresh before every step rather than captured once: the
	 * whole point of the check is to see what the machine is doing NOW.
	 */
	run(conn: RunConnector, om: () => ObjectModel, opts: RunOptions = {}): AsyncGenerator<ProcEvent, void, void> {
		// An arrow cannot be a generator, so the procedure is named for the body.
		const sole: Procedure = this;
		return Procedure.#guarded<never>(conn, om, opts, async function* (walk) {
			if (yield* walk(sole)) yield { kind: "done" };
		});
	}

	/**
	 * Run a list of plans as ONE run: each leg planned from its own fresh
	 * reading, the legs chained position to position, and ONE restore at the
	 * end of the whole thing.
	 *
	 * @invariant a-run-returns-once-to-the-position-it-found
	 * @rung 7  sole-constructor type, borrowed — a leg that starts where another
	 *          ended can only be built by `#planLeg` with a non-null `after`,
	 *          and the one call that passes one is in this method's loop; `plan`,
	 *          the only planner anything outside the class can reach, always
	 *          passes null. So a later leg cannot exist outside a run that has
	 *          just walked the leg before it, and its `Procedure` never leaves
	 *          this method: the `leg` event carries the plan and the reading,
	 *          not the procedure. The restore is not this method's to send or to
	 *          forget — `#guarded` owns the one `finally`, and it sends the
	 *          restore of the LAST procedure handed to `walk`, which is the only
	 *          way this body can send a step at all. Every leg's restore returns
	 *          to `runPrior.position`, a field of the branded `RunPrior`
	 *          (preconditions.ts) that no leg's own reading can stand in for. So
	 *          between two legs there is no code path that sends a return, a
	 *          tool change or a shaper, and after the last leg — or after the
	 *          leg a failure, a refusal, a cancel or an abandoned consumer ended
	 *          the run in — there is exactly one restore. The universal
	 *          `x as unknown as T` escape is not counted against this rung
	 * @why Gabe, 2026-12-10: "A for 256" — the head returns only once, at the
	 *      end of the whole Measure run; nothing moves between the two parts.
	 *      While each leg restored for itself, leg 2 read the POLLED model
	 *      straight after leg 1's return move: a model still saying `busy`
	 *      refused the second axis, and a model still showing the head where
	 *      leg 1 ended made that the "found" position the run then parked at
	 *
	 * `gate` is asked once per leg, when that leg is about to start, and
	 * answers with the fresh reading to plan it from — or null, which ends the
	 * run there with the restore still going out (the caller knows why it said
	 * no: a stop, a cancel, a machine that refused the reading).
	 */
	static runLegs(
		plans: readonly Plan[],
		runPrior: RunPrior,
		gate: (plan: Plan) => Promise<LegGate | null>,
		conn: RunConnector,
		om: () => ObjectModel,
		opts: RunOptions = {},
	): AsyncGenerator<RunEvent, void, void> {
		return Procedure.#guarded<RunEvent>(conn, om, opts, async function* (walk) {
			/** The leg that has just been walked to its end, or null before the
			 *  first: where the next one starts from. */
			let after: Plan | null = null;
			for (const plan of plans) {
				const gated = await gate(plan);
				if (gated === null) return;
				const planned = Procedure.#planLeg(plan, after, gated.pre, gated.cfg, gated.now, gated.rate, runPrior);
				if (!planned.ok) {
					yield { kind: "refused", refusal: planned.refusal };
					return;
				}
				yield { kind: "leg", plan, pre: gated.pre };
				if (!(yield* walk(planned.proc))) return;
				after = plan;
			}
			yield { kind: "done" };
		});
	}

	/**
	 * The one `try`/`finally` a run has: `body` sends steps only through the
	 * `walk` it is handed, and the restore that goes out at the end is the
	 * restore of the LAST procedure `walk` was given.
	 *
	 * One place rather than a `finally` per leg, and that is the mechanism of
	 * `a-run-returns-once-to-the-position-it-found`: a body that walks two
	 * procedures back to back sends one restore, and a body cannot walk a
	 * procedure without making it the one whose restore is owed.
	 */
	static async *#guarded<E>(
		conn: RunConnector,
		om: () => ObjectModel,
		opts: RunOptions,
		body: (walk: (proc: Procedure) => AsyncGenerator<ProcEvent, boolean, void>) => AsyncGenerator<E | ProcEvent, void, void>,
	): AsyncGenerator<E | ProcEvent, void, void> {
		// Functions, not narrowed reads: the same questions are asked again after
		// an await, and TypeScript would otherwise carry the first answer forward.
		// `halted` is the operator's stop and ends the run with nothing further
		// sent; `cancelled` is every reason to take no further STEP, of which a
		// halt is one.
		const halted = (): boolean => opts.stop?.stopped === true;
		const cancelled = (): boolean => halted() || opts.signal?.aborted === true;
		const clock: Clock = { sleep: opts.sleep ?? realSleep, now: opts.now ?? Date.now, cancelled };
		// A holder rather than a `let`: it is written from inside `walk`, and
		// TypeScript would otherwise carry `null` forward into the `finally`.
		const owed: { proc: Procedure | null } = { proc: null };
		const walk = (proc: Procedure): AsyncGenerator<ProcEvent, boolean, void> => {
			owed.proc = proc;
			return proc.#walk(conn, om, clock, halted);
		};
		try {
			yield* body(walk);
		} catch (err) {
			yield { kind: "failed", error: describe(err) };
		} finally {
			// The restore is SENT before the event is yielded, so a consumer that
			// walked away — a `break`, a `.return()` — still gets the machine put
			// back: these awaits have all completed by the time execution
			// suspends at the yield, whether or not anyone is still listening.
			// Nothing here consults `signal`, because a cancelled run is exactly
			// the case that must still be undone.
			//
			// A HALTED run is the one exception, and it is the operator's own:
			// ABORT stops the machine and RESET sends it nothing, and this
			// restore is a move, behind a tool change when the run made one
			// (control/machineAbort.ts).
			// `sendAll` asks again before every code, so a halt that lands while
			// the restore is going out stops it there — and no `restored` is
			// yielded for a restore that did not finish, which is what makes the
			// screen say the machine was not put back.
			//
			// Nothing is owed by a run that never walked a procedure: a first
			// leg its gate or `plan` refused has sent nothing to undo.
			const last = owed.proc;
			if (last !== null) {
				const problem = await sendAll(conn, last.#restore.codes, halted, last.#restore.sendBudgetMs);
				if (!halted()) {
					if (problem === null) yield { kind: "restored", shaper: last.#restore.shaper };
					else yield { kind: "failed", error: `restore failed: ${describeSend(problem)}` };
				}
			}
		}
	}

	/**
	 * Send this procedure's steps and retrieve each capture — and nothing
	 * else: no restore, no `done`. Returns whether every step completed.
	 *
	 * `#`-private and reached only through `#guarded`'s `walk`, which is what
	 * keeps steps and their restore from being sent apart.
	 */
	async *#walk(conn: RunConnector, om: () => ObjectModel, clock: Clock, halted: () => boolean): AsyncGenerator<ProcEvent, boolean, void> {
		const cancelled = clock.cancelled;
		for (const [index, step] of this.#steps.entries()) {
			if (cancelled()) return false;

			const where = `step ${index + 1} of ${this.#steps.length} (${step.label})`;
			// Retried, not slept through: a machine already where it should be
			// costs one read, and one that never arrives still fails. Only the
			// step after an arrival, and a later leg's arrival, carry a budget
			// above zero.
			let mismatch = positionMismatch(om(), step.expectPosition);
			const deadline = clock.now() + step.settleMs;
			while (mismatch !== null && clock.now() < deadline) {
				if (cancelled()) return false;
				await clock.sleep(POSITION_POLL_MS);
				mismatch = positionMismatch(om(), step.expectPosition);
			}
			if (mismatch !== null) {
				yield { kind: "failed", error: `${where}: ${mismatch}` };
				return false;
			}

			yield { kind: "step", index, label: step.label };

			// Before the codes go out, so a board that cannot prove a capture
			// is refused while the carriage is still standing still.
			const watching = beginWatch(om(), this.pre.accel, step.capture);
			if (watching.kind === "no-counter") {
				yield { kind: "failed", error: `${where}: ${noCounter(this.pre.accel)}` };
				return false;
			}
			// Every step carries its own deadline, because "how long may one of
			// these codes hold the transport" is a property of the WORK, not
			// of whether it records: a recording step gets the budget its own
			// recording produced, a tool change gets a dock cycle's worth, and
			// a step that only states a shaper keeps the flat default.
			const rejected = await sendAll(conn, step.codes, halted, step.sendBudgetMs);
			// Stopped part-way through the step's codes, or while the last of
			// them was on the wire. Whatever the transport said about a send
			// the operator cut short is not this run's failure to report.
			if (halted()) return false;

			if (watching.kind === "none") {
				if (rejected === null) continue;
				yield { kind: "failed", error: `${where}: ${describeSend(rejected)}` };
				return false;
			}

			const watch = watching.watch;
			const outcome = await awaitCapture(conn, om, watch, clock);
			if (outcome.ok) {
				yield { kind: "capture", file: watch.file, csv: outcome.csv };
				continue;
			}
			if (outcome.cancelled) return false;
			const because = rejected === null ? outcome.reason : `${describeSend(rejected)} — ${outcome.reason}`;
			yield { kind: "failed", error: `${where}: ${because}` };
			return false;
		}
		return true;
	}

	/**
	 * The sole producer anything outside this class can reach. Exported below
	 * as `planProcedure`; it is a static because TypeScript's `private`
	 * constructor is reachable only from inside the class body, and a
	 * module-level function would have to be handed a seam to bypass.
	 *
	 * It plans a run's FIRST leg — the one that starts where the head was
	 * found. A leg that starts where another ended is `runLegs`' to plan.
	 */
	static plan(plan: Plan, pre: Preconditions, cfg: ShapingConfig, now: number, rate: SampleRate, runPrior: RunPrior): PlanResult {
		return Procedure.#planLeg(plan, null, pre, cfg, now, rate, runPrior);
	}

	/**
	 * Plan one leg. `after` is the plan of the leg this one follows in the same
	 * run, or null for a run's first: it decides where the leg starts from, and
	 * nothing else about it.
	 */
	static #planLeg(
		plan: Plan,
		after: Plan | null,
		pre: Preconditions,
		cfg: ShapingConfig,
		now: number,
		rate: SampleRate,
		runPrior: RunPrior,
	): PlanResult {
		// First, because it is about the REQUEST and needs no machine to answer:
		// a plan that measures nothing is refused before the reading is even
		// consulted. This is also what keeps `plan` total — a zero speed would
		// divide by nothing on the way to a capture length, and a zero-length
		// move produces no file at all, so neither may reach the arithmetic.
		if (!measurable(plan)) return { ok: false, refusal: { kind: "not-measurable" } };

		if (now - pre.readAt > STALE_MS) return { ok: false, refusal: { kind: "stale" } };

		// The box the reading was taken against must still be the box in
		// config. A user who redrew the envelope between the read and the plan
		// has invalidated the reading, and "stale" is exactly what that is.
		if (cfg.envelope === null) return { ok: false, refusal: { kind: "no-envelope" } };
		if (!sameEnvelope(cfg.envelope, pre.envelope)) return { ok: false, refusal: { kind: "stale" } };

		// The PLAN's own points only. A rectangle is convex, so every move
		// BETWEEN two of them stays in the box. The moves that may not are the
		// two with the FOUND position at one end: the first, a straight line
		// from there to the plan's start, and a tool-change restore's return to
		// it. Those paths are deliberately not checked, and a head parked
		// outside the box is not refused (#256) — the position a tool-loading
		// script leaves the head at is safe for any next move (Gabe, 2026-12-09;
		// .claude/rules/architecture.md § Machine motion after a tool load).
		for (const point of visitedPoints(plan)) {
			if (!inside(point, pre.envelope)) {
				return { ok: false, refusal: { kind: "plan-leaves-envelope", point: { x: point.x, y: point.y } } };
			}
		}

		// The recording, LAST, because it is the only refusal that needs the
		// machine's acceleration and the board's sampling rate rather than the
		// geometry. A pass whose capture cannot be expressed as an M956 is refused
		// here rather than sent and rejected mid-run, which would leave the
		// carriage parked halfway through a plan.
		// WHAT THE RUN DOES ABOUT THE TOOL, decided here and used three times:
		// by the step that picks it up, by the origin every later step chains
		// from, and by the restore that gives it back. One decision, because a
		// second reading of "does this run change tools" is a second chance to
		// answer it differently — and the two wrong answers are a run that
		// picks up without putting back, and a plan whose positions assume a
		// carriage that went to the dock never moved.
		const change = toolChangeFor(runPrior);
		// Only when a `T` is actually going out. A run measuring the head that is
		// already on the carriage has no tool to look up and no reason to be
		// refused over one — and `state.currentTool` naming it is a better proof
		// that the tool exists than the `tools` array is, since the firmware put
		// it there. What this catches is the send: `T9` on a four-head machine is
		// not an error RRF reports, it runs `tfree` for the OLD tool and then
		// selects nothing (reference/duet-gcode.md, T), so the run would carry on
		// and record a BARE CARRIAGE under the name of a head.
		if (change.kind === "change" && !pre.toolNumbers.includes(change.select)) {
			return { ok: false, refusal: { kind: "no-such-tool", tool: change.select } };
		}
		// Every run's first step hands the carriage over at the plan's start —
		// a tool change by its approach, a run with none by the approach alone
		// (#256) — so every later step chains from there, whatever was found.
		const origin = planStart(plan);

		const timed = timedPasses(plan, pre, rate, origin);
		if (!timed.ok) return { ok: false, refusal: timed.refusal };

		// WHERE THE LEG STARTS, decided once and used twice: by the arrival that
		// leaves it and by the restore, which may have to go out from it. Never
		// `pre.position` — the run's found position is `runPrior`'s, and a later
		// leg starts where the PLAN before it ended, which is arithmetic and not
		// a reading of a model that may still be catching up with that leg.
		const start: LegStart = after === null
			? { kind: "found", at: runPrior.position }
			: { kind: "after-leg", at: planEnd(after) };

		return {
			ok: true,
			proc: new Procedure(
				now,
				stepsFor(plan, pre, timed.passes, change, start, origin, timed.accel),
				restoreFor(plan, runPrior, change, start, timed.accel),
				pre,
			),
		};
	}
}

/**
 * The sole producer of a `Procedure`, under the name the plan and the cards
 * use. Identical to `Procedure.plan` — the same function object, not a wrapper
 * that could drift from it.
 */
export const planProcedure = Procedure.plan;

/**
 * The sole route to a run of more than one leg, under the name the runner
 * uses. Identical to `Procedure.runLegs` — the same function object.
 */
export const runLegs = Procedure.runLegs;

// --- is there anything to measure? ------------------------------------------

const positiveFinite = (v: number): boolean => Number.isFinite(v) && v > 0;
const wholeAtLeastOne = (v: number): boolean => Number.isInteger(v) && v >= 1;

/**
 * Does this leg take an expressible amount of time?
 *
 * `distMm / speed` is the cruise term of every move and the only place the
 * arithmetic can leave the number line: both are finite and positive by the
 * checks beside this one, but a speed small enough — and `parseShapingDefaults`
 * accepts any positive finite number — overflows the quotient to Infinity, and
 * `seconds()` refuses to mint that. This is what keeps `plan` TOTAL: it is the
 * one input that would otherwise throw out of it rather than refuse.
 */
const timeable = (dist: number, speed: number): boolean => Number.isFinite(Math.abs(dist) / speed);

/**
 * Does this plan describe a run the machine could actually measure?
 *
 * A zero-length excitation move is the case that matters: measured against
 * mock-duet on 2026-08-22, a capture armed before one produces NO FILE, so a
 * run built from it would move, wait out its whole capture budget and fail —
 * ten seconds after the point at which the answer was already knowable.
 *
 * The sample count is NOT among the things checked here, because it is no
 * longer among the things a plan can say: `captureTiming` derives it from this
 * very motion, so a plan with a measurable move has a positive sample count by
 * construction. What a derived count can still be is too LARGE for the board,
 * and that is `capture-too-long` — decided in `plan`, where the machine's
 * acceleration and the board's rate are in hand. `cmd.captureMove` still
 * throws on a bad count, which is right for a builder; between the two, nothing
 * a caller of `plan` can ask for reaches the throw.
 */
function measurable(plan: Plan): boolean {
	switch (plan.kind) {
		case "ring":
			return Number.isFinite(plan.distMm) && plan.distMm !== 0
				&& positiveFinite(plan.speed)
				&& timeable(plan.distMm, plan.speed)
				&& wholeAtLeastOne(plan.repeats);
		case "sweep":
			return Number.isFinite(plan.distMm) && plan.distMm !== 0
				&& plan.speeds.length > 0
				&& plan.speeds.every((s) => positiveFinite(s) && timeable(plan.distMm, s));
		case "verify":
			return measurable(plan.ring);
		default: {
			const unhandled: never = plan;
			throw new Error(`unknown plan kind: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

// --- geometry ---------------------------------------------------------------

const sameEnvelope = (a: Envelope, b: Envelope): boolean =>
	a.x[0] === b.x[0] && a.x[1] === b.x[1] && a.y[0] === b.y[0] && a.y[1] === b.y[1];

/** Is this point in the box? Half-open would be a different box; inclusive is
 *  what the operator drew. Asked of the points a PLAN visits and of nothing
 *  else — where the head is parked is not a question this lab asks (#256). */
const inside = (p: Point, e: Envelope): boolean =>
	p.x >= e.x[0] && p.x <= e.x[1] && p.y >= e.y[0] && p.y <= e.y[1];

/** `from`, displaced along one axis. The other coordinate is carried through
 *  unchanged, which is what keeps every commanded move axis-aligned. */
const along = (from: Point, axis: "X" | "Y", dist: Mm): Point =>
	axis === "X" ? { x: mm(from.x + dist), y: from.y } : { x: from.x, y: mm(from.y + dist) };

/**
 * Where this plan's FIRST measured pass begins — the point the run is centred
 * on, and therefore the point a tool change has to hand the carriage back at.
 *
 * The one derivation of "where does this run start". `runOrigin` (runPlan.ts)
 * is this function over the first plan of a list, so the map the operator
 * approves, the approach every run's first step commands and the position every later
 * step is checked against are three readings of one answer.
 *
 * Total over the plan union with a `never` arm: a plan kind that cannot say
 * where it starts does not compile.
 */
export function planStart(plan: Plan): Point {
	switch (plan.kind) {
		case "ring":
		case "sweep":
			return plan.start;
		case "verify":
			return plan.ring.start;
		default: {
			const unhandled: never = plan;
			throw new Error(`unknown plan kind: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * Where a plan leaves the carriage when every pass of it has run: the last
 * pass's far end. What the NEXT leg of the same run starts from.
 *
 * Read off `passesFor` — the same passes the commands are built from — so the
 * point a later leg is checked against is the point the leg before it was
 * commanded to, and not a second idea of how a ring or a sweep ends.
 */
function planEnd(plan: Plan): Point {
	const start = planStart(plan);
	const passes = passesFor(plan, start);
	return passes.length === 0 ? start : passes[passes.length - 1]!.to;
}

/**
 * Where a leg starts, and how that is known.
 *
 *  - `found` — a run's first leg: the head is where the run's opening reading
 *    found it (`RunPrior.position`).
 *  - `after-leg` — a later leg: the head is where the plan before it ended,
 *    and the tool the run measures is already on the carriage.
 */
type LegStart =
	| { readonly kind: "found"; readonly at: Point }
	| { readonly kind: "after-leg"; readonly at: Point };

/**
 * The fastest speed this plan already commands.
 *
 * What the approach and the return leg are driven at. Deliberately not a new
 * setting: a travel feed of its own would be a second number meaning "how fast
 * the lab moves", and it would be the only speed in the run the operator never
 * saw. Taking the plan's own top speed means the approach introduces no
 * velocity the run was not going to reach anyway.
 *
 * Total, and safe: `measurable` has already refused a plan with no positive
 * finite speed, so `Math.max` here is over a non-empty list of real numbers.
 */
function topSpeed(plan: Plan): MmPerS {
	switch (plan.kind) {
		case "ring":
			return plan.speed;
		case "verify":
			return plan.ring.speed;
		case "sweep":
			return mmPerS(Math.max(...plan.speeds));
		default: {
			const unhandled: never = plan;
			throw new Error(`unknown plan kind: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * Every point the PLAN commands the machine to. Moves between them are
 * straight lines and the envelope is convex, so containing these contains the
 * whole of the plan's own path. Where the head was found is not one of them.
 */
function visitedPoints(plan: Plan): readonly Point[] {
	switch (plan.kind) {
		case "ring":
			return [plan.start, along(plan.start, plan.axis, plan.distMm)];
		case "sweep":
			// A sweep exercises both axes from a shared origin, so its extent is
			// the two corners of an L, never the diagonal one.
			return [plan.start, along(plan.start, "X", plan.distMm), along(plan.start, "Y", plan.distMm)];
		case "verify":
			return visitedPoints(plan.ring);
		default: {
			const unhandled: never = plan;
			throw new Error(`unknown plan kind: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

// --- steps ------------------------------------------------------------------

/** RRF's F is always mm/min; the lab thinks in mm/s, as accelerometer work
 *  does. One conversion, here. */
const feedOf = (speed: MmPerS): number => speed * 60;

/** `<prefix>_Xp0.csv` — axis, direction, repeat. One producer, so the name the
 *  procedure waits for and the name M956 writes cannot be spelled apart. */
const ringCaptureName = (prefix: string, axis: "X" | "Y", dir: "p" | "m", index: number): string =>
	`${prefix}_${axis}${dir}${index}.csv`;

/**
 * `<prefix>_X_100.csv` — axis, then the speed that leg was driven at.
 *
 * A DIFFERENT convention from a ring's, deliberately. A sweep is one move at
 * many speeds, and `shaping/captures.ts speedFamilies` collects exactly
 * `<prefix>_<axis>_<speed>.csv` into the family the Sweep card draws its heat
 * map from. Named any other way a live sweep would leave files nothing on this
 * screen could collect — a run that worked and a result that was unreachable.
 *
 * The speed goes in as written and that family regex recognises whole numbers
 * only, so the ladder that builds a sweep's speeds (shaping/runPlan.ts) is what
 * keeps them whole and distinct. Two speeds that rounded together would be two
 * captures under one name, which is one capture.
 */
const sweepCaptureName = (prefix: string, axis: "X" | "Y", speed: MmPerS): string =>
	`${prefix}_${axis}_${speed}.csv`;

const xy = (p: Point): ReadonlyArray<{ axis: "X" | "Y"; mm: Mm }> => [
	{ axis: "X", mm: p.x },
	{ axis: "Y", mm: p.y },
];

/**
 * One measured pass, as GEOMETRY: where the carriage must already be, where the
 * positioning move puts it, and the excitation leg the accelerometer records.
 *
 * The single producer of a plan's shape. `stepsFor` turns a pass into the
 * commands that perform it; `plannedSegments` turns the same pass into the
 * polyline the Capture card's map draws. So the picture an operator approves and
 * the moves an armed confirm sends are two renderings of ONE derivation rather
 * than two arithmetics that agree today.
 *
 * Not a hypothetical: the map exists so the operator can see the moves before
 * arming them, and a map computed from its own reading of the plan would be a
 * drawing of a run that might not be the one about to happen — worse than no map.
 */
type Pass = {
	readonly at: Point;
	readonly from: Point;
	readonly to: Point;
	readonly speed: MmPerS;
	readonly file: string;
	readonly label: string;
};

/**
 * How far the excitation leg travels, off the very points the G1 will name.
 *
 * Not `plan.distMm`: a pass's legs are `from` and `to`, and the recording has to
 * cover the move that will actually be COMMANDED. Both are axis-aligned by
 * construction (`along` carries the other coordinate through unchanged), so one
 * of these terms is always zero and the sum is the length.
 */
const passDistance = (p: Pass): Mm => mm(Math.abs(p.to.x - p.from.x) + Math.abs(p.to.y - p.from.y));

// --- how long a pass records ------------------------------------------------

/**
 * The board's accelerometer sampling rate, as the board itself reported it.
 *
 * @invariant sample-rate-came-from-the-board
 * @rung 7  branded type — the brand is `unique symbol`-keyed and unexported, so
 *          a plain number is not assignable to `SampleRate` and the only two
 *          producers are in this file: `sampleRateFrom`, which parses an M955
 *          report, and `readSampleRate`, which asks the board for one. There is
 *          no default and no fallback constant to reach for, so a procedure
 *          cannot be planned against an assumed rate — `Procedure.plan` takes
 *          one as an argument and will not compile without it. The universal
 *          `x as unknown as T` escape is not counted against this rung
 * @why `samples / rate` is the whole recording. M955's S parameter PERSISTS on
 *      the board (reference/duet-gcode.md, M955 notes: "These configuration
 *      settings persist until they are changed"), so the rate in force is
 *      whatever somebody last set — 1375 Hz on Gabe's toolboard, but nothing in
 *      this UI put it there. A constant here would silently mis-size every
 *      capture on any machine configured differently, and the error is
 *      proportional: at half the assumed rate every recording is twice as long
 *      as planned and the dwell derived from it covers half of it
 */
declare const __sampleRate: unique symbol;
export type SampleRate = Hz & { readonly [__sampleRate]: true };

/**
 * The rate out of an M955 report, or null when the reply is not one.
 *
 * RRF answers `M955 P<addr>` with a sentence — observed shape (mock-duet's
 * `reportAccelerometer`, itself modelled on the 3.6 firmware's own wording):
 * `Accelerometer 20:0 type LIS3DH with orientation 41 samples at 1344Hz with
 * 10-bit resolution`. Only the rate is taken, and it is taken by the UNIT
 * rather than by position in the sentence, because the rest of that string is
 * the firmware's to reword.
 *
 * Null, never a guess. A reply this cannot read is an unknown rate, and an
 * unknown rate is a refusal (`no-sample-rate`) rather than an assumption.
 */
export function sampleRateFrom(reply: string): SampleRate | null {
	const m = /(\d+(?:\.\d+)?)\s*Hz/i.exec(reply);
	if (m === null) return null;
	const value = Number(m[1]);
	return Number.isFinite(value) && value > 0 ? (hz(value) as SampleRate) : null;
}

/**
 * Ask the board what its accelerometer is configured for.
 *
 * `cmd.accelConfig` sends P and nothing else, which REPORTS rather than sets
 * (reference/duet-gcode.md, M955 notes) — so calling this cannot change the
 * configuration it is reading. It lives in this file because `sendCode` does:
 * shaping talks to the machine here or nowhere (test/shaping-motion-fence).
 *
 * A rejected request or an unreadable reply is null, and the caller refuses.
 */
export async function readSampleRate(conn: Pick<ConnectorWrites, "sendCode">, addr: AccelTarget): Promise<SampleRate | null> {
	try {
		return sampleRateFrom(await conn.sendCode(cmd.accelConfig(addr)));
	} catch {
		return null;
	}
}

/**
 * The mode whose ring-down a capture has to outlast, when one is known.
 *
 * `f` in Hz and `zeta` dimensionless — the two numbers `fitDecay` returns, so a
 * measured mode is one of these without conversion.
 */
export type RingMode = {
	readonly f: Hz;
	readonly zeta: number;
};

/**
 * Margin on the computed ring-down before it is recorded.
 *
 * `f` and `zeta` reaching this are estimates — either the fit's, which carries
 * a few per cent of frequency error by construction (engine/fit.ts MIN_CYCLES),
 * or a shaper's tuning. A quarter more recording is a fraction of a second on a
 * typical pass and removes the case where a slightly optimistic zeta ends the
 * record inside the ring it was supposed to capture.
 */
const RING_MARGIN = 1.25;

/**
 * Fixed cost in a capture's wait budget: the board's own file write, the
 * listing round-trips, and the download — everything that does not scale with
 * the recording. This is the OLD flat budget, kept as the floor it always
 * really was rather than as the whole answer.
 */
const CAPTURE_OVERHEAD_MS = 10_000;

/**
 * How many multiples of the recording the budget allows on top of that.
 *
 * Two: one for the recording itself, which cannot be hurried, and one for the
 * write and transfer, which grow with it — a capture is one CSV row per sample.
 */
const CAPTURE_WRITE_FACTOR = 2;

/**
 * The part of a recording step's queued work that the recording itself does
 * not account for: the positioning move to the pass start — of no length on a
 * run's first pass, since the approach is its own step with its own deadline
 * (`travel`), and one leg of the plan at most after that — the
 * {@link SETTLE_MS} pause before the arm, and the HTTP round trip on top of
 * all of it.
 *
 * This is the connector's flat per-request budget, kept as the FLOOR of a
 * capture step's send deadline rather than as the whole of it — the same
 * reading {@link CAPTURE_OVERHEAD_MS} takes of the old flat wait. Raising the
 * flat default instead would have been the wrong shape twice over: it would
 * charge every short request for the lab's longest one, and it would still
 * fail the first code that outlived whatever the new number was.
 */
const SEND_FLOOR_MS = 5_000;

/**
 * The most samples one M956 may ask for.
 *
 * RRF's own M956 documentation states no bound on S (reference/duet-gcode.md,
 * M956), and reference/dwc's InputShaping plugin simply hard-codes `S1000`
 * (RecordMotionProfileDialog.vue:555), so neither is the source. The bound is
 * the wire format: the sample count crosses CAN as a 16-bit field, which is the
 * same reading mock-duet's own `MAX_SAMPLES` already takes
 * (packages/mock-duet/src/accelerometer.ts). The two are deliberately
 * independent — the mock models the BOARD's refusal and this models what the UI
 * will ask for — and this one is the lower-or-equal of the pair, so the UI
 * refuses before the board has to.
 *
 * At 1375 Hz this is 47 s of continuous recording, which no plan a person would
 * arm gets near; what it catches is the ladder that ran away — a 25 mm/s pass
 * over a 1 m axis is 40 s and 55,000 samples, and one more halving is over.
 *
 * @invariant no-m956-over-the-boards-limit
 * @rung 6  choke-point — every M956 this app can send is built by `captureStep`,
 *          which is reached only from `stepsFor`, which is reached only from the
 *          private constructor `Procedure.plan` calls; `plan` runs
 *          `timedPasses` first and returns `capture-too-long` for any pass over
 *          this bound, so a `Procedure` carrying an oversized capture is not one
 *          that can be built. Nothing outside this file can reach a
 *          `GcodeCommand` of a procedure to send one itself: the codes are
 *          `#`-private and `preview` hands out plain strings `sendCode` refuses
 * @why the alternative is finding out mid-run. The board rejects the M956, the
 *      G1 that follows it still executes, and the run ends with the carriage
 *      somewhere unplanned and the lab's shaper still applied — a refusal that
 *      arrives after the machine has moved is not a refusal
 * @debt the NUMBER is a reading of the wire format, not a measurement: RRF's
 *       source is not vendored here and its M956 docs state no bound. Promote by
 *       walking a real toolboard up until it refuses and pinning the value that
 *       came back, or by citing the firmware's own field width. Until then the
 *       claim is only that the UI refuses before the board does, which holds for
 *       any true bound at or below this one
 */
export const MAX_CAPTURE_SAMPLES = 65535;

/**
 * The lengths of one recording, in seconds — everything that does not depend on
 * the board's sampling rate.
 *
 * Split from {@link CaptureTiming} on purpose. The Capture card states how long
 * each pass will record BEFORE any run has happened, and at that point nothing
 * has asked the board for its rate; the honest thing for it to show is the part
 * it actually knows. There is no nominal rate in this file for it to reach for.
 */
export type CaptureWindow = {
	/** The excitation move, start to stop. */
	readonly moveS: Seconds;
	/** Recording that must follow the stop, for the fit to have a ring-down. */
	readonly ringS: Seconds;
	/** The whole record: lead-in, move, ring-down. */
	readonly captureS: Seconds;
};

/**
 * The recording a pass needs, as a whole: seconds, samples, the dwell that
 * keeps the carriage still for them, and the budget the file is waited for in.
 *
 * @invariant one-capture-timing
 * @rung 8  illegal state unrepresentable — the sample count, the dwell, the
 *          wait budget and the send deadline are four consequences of one
 *          recording and are produced by one function from one argument, so
 *          "the dwell disagrees with the capture length" is not a state this
 *          type can hold, and neither is "the deadline disagrees with the
 *          dwell": `sendBudgetMs` is derived from the SAME `recordS` that
 *          `dwellMs` is, in the same expression, so the send site cannot be
 *          told a different duration from the one the codes were built with.
 *          `dwellMs` is
 *          derived from `samples`, not recomputed from `captureS`, so the
 *          rounding that turns seconds into a whole M956 S cannot leave the
 *          dwell a sample short. There is no other producer and no field to set
 *          by hand: `Pass` carries no sample count, `RingPlan`/`SweepPlan` carry
 *          none, and `ShapingDefaults` no longer has one
 * @why the constant this replaced was 1500 ms of dwell beside a free-floating
 *      `samples` setting, and on 2026-08-23 a sweep recorded 7.5 s against it —
 *      every following pass landed inside the previous pass's file. The two
 *      numbers had no way to know about each other, and neither knew about the
 *      move
 */
export type CaptureTiming = CaptureWindow & {
	/** The rate the seconds were turned into samples at. */
	readonly rate: Hz;
	/** M956's S. */
	readonly samples: number;
	/** G4 P after the excitation move — long enough that the carriage is not
	 *  what ends the recording. */
	readonly dwellMs: number;
	/** How long `awaitCapture` may wait for this capture's file. */
	readonly budgetMs: number;
	/**
	 * How long ONE code of the step that makes this recording may keep the
	 * transport busy — `sendCode`'s per-call deadline.
	 *
	 * It exists because the flat 5 s request budget is a constant that has to
	 * agree with a physical fact it never consults: DSF answers
	 * `POST /machine/code` only once the code has EXECUTED, so a pass that
	 * derived a `G4 P3601` and moves for 2.01 s produces a request that waits
	 * 5.61 s, and on 2026-08-23 that aborted the second pass of a sweep twice
	 * on Gabe's machine while the board carried on perfectly well.
	 */
	readonly sendBudgetMs: number;
};

/**
 * How long a `dist` move at `speed` takes under `accel`, start to stop.
 *
 * Trapezoid when there is room to reach `speed` — ramp up, cruise, ramp down,
 * which is `dist/speed + speed/accel` — and a triangle when there is not, where
 * the move never gets there and takes `2*sqrt(dist/accel)`. RRF's own planner
 * does more than this (jerk, junction deviation, input shaping's own extension),
 * all of which make the real move LONGER, so this is a lower bound and the
 * margins above sit on top of it.
 *
 * `accel` is the travel acceleration as the board reported it, read from where
 * its firmware line keeps it (`travelAcceleration`, preconditions.ts); there is no
 * fallback, which is why `plan` refuses `no-acceleration` when the model has
 * none.
 */
export function moveSeconds(dist: Mm, speed: MmPerS, accel: MmPerS2): Seconds {
	const d = Math.abs(dist);
	const rampD = (speed * speed) / accel;
	return seconds(d >= rampD ? d / speed + speed / accel : 2 * Math.sqrt(d / accel));
}

/**
 * How much recording must follow the stop.
 *
 * The bounds are the FITTER's, not new numbers. `decayWindow` opens its
 * analysis region `FIT_DEFAULTS.leadS` after the stop and reads at most
 * `FIT_DEFAULTS.windowS` of it, and it returns null — `short-window`, no fit at
 * all — unless at least `FIT_DEFAULTS.minWindowS` of samples are there. So
 * `leadS + minWindowS` is the least recording that can produce a fit and
 * `leadS + windowS` is the most that will ever be read. Recording outside that
 * band is either unusable or ignored, whatever the arithmetic says.
 *
 * Inside the band the length is the mode's own: the decay to
 * {@link DECAY_FLOOR}, the level the fit describes the ring down to, takes
 * `ln(1/0.15) / (2*pi*f*zeta)` seconds.
 *
 * WHEN THE MODE IS UNKNOWN — which is every first measurement, since f and zeta
 * are what the run is being made to find out — this returns the top of the
 * band. Not a guessed damping: the fitter's whole window is the most that could
 * ever be looked at, so recording it is the one choice that cannot be too short
 * for any machine, and it costs 0.45 s of recording per pass against the best
 * case. Assuming a damping instead would be assuming a machine, and the
 * lightest the fitter accepts (zeta 0.005, engine/fit.ts) would ask for 6 s of
 * ring-down at 10 Hz — far more than the window that would read it.
 */
export function ringSeconds(mode: RingMode | null): Seconds {
	const shortest = FIT_DEFAULTS.leadS + FIT_DEFAULTS.minWindowS;
	const longest = FIT_DEFAULTS.leadS + FIT_DEFAULTS.windowS;
	if (mode === null || !(mode.f > 0) || !(mode.zeta > 0)) return seconds(longest);
	const decay = (Math.log(1 / DECAY_FLOOR) / (2 * Math.PI * mode.f * mode.zeta)) * RING_MARGIN;
	return seconds(Math.min(longest, Math.max(shortest, decay)));
}

/** The seconds of one pass's recording. Pure: numbers in, numbers out. */
export function captureWindow(dist: Mm, speed: MmPerS, accel: MmPerS2, mode: RingMode | null): CaptureWindow {
	const moveS = moveSeconds(dist, speed, accel);
	const ringS = ringSeconds(mode);
	return { moveS, ringS, captureS: seconds(LEAD_IN_S + moveS + ringS) };
}

/**
 * The same recording in samples, plus the two waits that must cover it.
 *
 * The DWELL is computed from `samples`, not from `captureS`: `samples` is what
 * M956 is actually given, so `samples / rate` is what the board actually
 * records, and a dwell derived from anything else can be a rounding short. It
 * subtracts the move but NOT the lead-in — the conservative reading, since a
 * record that began later than we think ends later too, and the lead-in is the
 * one term measured off a handful of files rather than derived. That costs
 * about 0.12 s of standing still per pass and removes the whole class of "the
 * next move started while the sensor was recording".
 *
 * The BUDGET covers the same recording twice over — once because the file
 * cannot exist before the recording ends, once for the write and the transfer,
 * which grow with it — on top of the fixed overhead that was the old flat 10 s.
 *
 * The SEND DEADLINE is the whole recording plus {@link SEND_FLOOR_MS} and the
 * settle, because the recording IS the queued work: `recordS` is the move plus
 * the dwell by construction (the dwell is `recordS` minus the move), so one
 * term covers both of the codes that take real time, and the floor covers the
 * approach and the round trip. Derived from `recordS` rather than added up out
 * of `dwellMs` and `moveS` for the same reason the dwell is: one arithmetic,
 * one rounding, no second opinion about how long this pass takes.
 */
export function captureTiming(w: CaptureWindow, rate: SampleRate): CaptureTiming {
	const samples = Math.max(1, Math.ceil(w.captureS * rate));
	const recordS = samples / rate;
	return {
		...w,
		rate,
		samples,
		dwellMs: Math.ceil(Math.max(0, recordS - w.moveS) * 1000),
		budgetMs: CAPTURE_OVERHEAD_MS + Math.ceil(recordS * 1000 * CAPTURE_WRITE_FACTOR),
		sendBudgetMs: SEND_FLOOR_MS + SETTLE_MS + Math.ceil(recordS * 1000),
	};
}

/**
 * The mode a plan already knows about, or null.
 *
 * A VERIFY plan carries the shaper under test, and a named shaper's F and S ARE
 * the mode it was built to cancel — the same f and zeta the fit produced. The
 * ring it leaves behind is at that frequency with that damping (a shaper
 * cancels amplitude, not decay rate), so its recording can be sized to it.
 *
 * A ring or a sweep is the measurement that FINDS f and zeta, so there is
 * nothing to know and this returns null. Deliberately not "the last fingerprint
 * we have": that would size a fresh measurement to a stale belief about the
 * machine, and the case where the belief is wrong is exactly the case the
 * measurement is being run to catch. The custom shaper form carries an impulse
 * train rather than an F/S pair and is null for the same reason.
 */
function modeOf(plan: Plan): RingMode | null {
	if (plan.kind !== "verify") return null;
	const spec = plan.spec;
	return spec.type === "custom" ? null : { f: spec.F, zeta: spec.S };
}

/** One pass and the recording it needs — produced together, so the codes that
 *  arm the capture and the codes that hold the carriage still for it cannot be
 *  built from two different ideas of how long it takes. */
type TimedPass = {
	readonly pass: Pass;
	readonly timing: CaptureTiming;
};

type TimedResult =
	// `accel` rides along as the proof it was reported: what times a travel move
	// is the same reading that timed the passes, and never a second null check.
	| { readonly ok: true; readonly passes: readonly TimedPass[]; readonly accel: MmPerS2 }
	| { readonly ok: false; readonly refusal: Refusal };

/**
 * Every pass of a plan with its recording attached, or the refusal that stops
 * the run before it starts.
 *
 * The two refusals are the two facts the arithmetic cannot proceed without and
 * must not invent: an acceleration the board never reported, and a recording
 * longer than one M956 can ask for.
 */
function timedPasses(plan: Plan, pre: Preconditions, rate: SampleRate, origin: Point): TimedResult {
	const accel = pre.travelAccel;
	if (accel === null) return { ok: false, refusal: { kind: "no-acceleration" } };
	const mode = modeOf(plan);
	const out: TimedPass[] = [];
	for (const pass of passesFor(plan, origin)) {
		const timing = captureTiming(captureWindow(passDistance(pass), pass.speed, accel, mode), rate);
		if (timing.samples > MAX_CAPTURE_SAMPLES) {
			return { ok: false, refusal: { kind: "capture-too-long", samples: timing.samples, max: MAX_CAPTURE_SAMPLES } };
		}
		out.push({ pass, timing });
	}
	return { ok: true, passes: out, accel };
}

/**
 * The longest recording any pass of these plans will make, for a card that
 * wants to say so before anything is armed.
 *
 * Seconds only, and that is the point: this is reached from the screen, which
 * has not asked the board for its sampling rate and must not pretend to know
 * it. It is the SAME `captureWindow` the run sizes its M956 with, over the same
 * `passesFor` the map draws, so the figure on the card is the figure the run
 * will use — one arithmetic, two readers.
 *
 * The longest rather than each, because a sweep's passes differ by the full
 * speed ratio and the number worth stating is the worst case. Null when there
 * is nothing to measure or the machine has not reported an acceleration.
 */
export function longestCapture(plans: readonly Plan[], origin: Point, accel: MmPerS2 | null): CaptureWindow | null {
	if (accel === null) return null;
	let longest: CaptureWindow | null = null;
	let where = origin;
	for (const plan of plans) {
		for (const pass of passesFor(plan, where)) {
			const w = captureWindow(passDistance(pass), pass.speed, accel, modeOf(plan));
			if (longest === null || w.captureS > longest.captureS) longest = w;
			where = pass.to;
		}
	}
	return longest;
}

function ringPasses(plan: RingPlan, origin: Point): Pass[] {
	const far = along(plan.start, plan.axis, plan.distMm);
	const passes: Pass[] = [];
	let where = origin;
	for (let i = 0; i < plan.repeats; i++) {
		// Out then back: the return leg is a capture in its own right AND is
		// what puts the carriage where the next repeat starts, so the run never
		// contains a move that is not being measured.
		for (const dir of RING_DIRECTIONS) {
			const from = dir === "p" ? plan.start : far;
			const to = dir === "p" ? far : plan.start;
			passes.push({
				at: where,
				from,
				to,
				speed: plan.speed,
				file: ringCaptureName(plan.namePrefix, plan.axis, dir, i),
				label: `${plan.axis}${dir === "p" ? "+" : "-"} ${plan.speed} mm/s (${i + 1}/${plan.repeats})`,
			});
			where = to;
		}
	}
	return passes;
}

function sweepPasses(plan: SweepPlan, origin: Point): Pass[] {
	const passes: Pass[] = [];
	let where = origin;
	for (const speed of plan.speeds) {
		for (const axis of PLANAR_AXES) {
			const to = along(plan.start, axis, plan.distMm);
			passes.push({
				at: where,
				from: plan.start,
				to,
				speed,
				file: sweepCaptureName(plan.namePrefix, axis, speed),
				label: `${axis}+ ${speed} mm/s`,
			});
			where = to;
		}
	}
	return passes;
}

/**
 * Every measured pass this plan makes, starting from `origin`.
 *
 * Total over the plan union with a `never` arm: a plan kind added without an
 * answer to "what does this do to the carriage" is a compile error rather than
 * a run that silently measures nothing.
 */
function passesFor(plan: Plan, origin: Point): readonly Pass[] {
	switch (plan.kind) {
		case "ring":
			return ringPasses(plan, origin);
		case "sweep":
			return sweepPasses(plan, origin);
		case "verify":
			// The shaper is applied by a step that does not move, so a verify run
			// traces exactly its ring.
			return ringPasses(plan.ring, origin);
		default: {
			const unhandled: never = plan;
			throw new Error(`unknown plan kind: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * One leg of a run, for the Capture card's XY map and for the file names it
 * states before arming.
 *
 * A UNION rather than a flag plus an optional name: the positioning leg is how
 * the carriage gets to the start and produces nothing, the capture leg is the
 * one the accelerometer is armed for and produces exactly one file. "Recorded,
 * but no file" and "a travel leg with a file name" are not states either half
 * of this feature can be in, so they are not states this type can say.
 *
 * The file name comes off the same `Pass` the M956 does — there is no second
 * spelling of a capture's name anywhere in the app, which is what lets the card
 * promise `t0_ring_Xp0.csv … t0_ring_Ym2.csv` and be right.
 */
export type PlannedSegment =
	| { readonly kind: "travel"; readonly from: Point; readonly to: Point; readonly label: string }
	| { readonly kind: "capture"; readonly from: Point; readonly to: Point; readonly label: string; readonly file: string };

/**
 * The polyline the carriage will trace, in send order, for a WHOLE armed run.
 *
 * A run is a LIST of plans — a measure run is a ring on X and a ring on Y — and
 * each plan starts wherever the one before left the carriage, so the chaining
 * belongs here rather than in a caller that would have to know a ring ends where
 * it began. Pass a one-element array for a single plan.
 *
 * Zero-length positioning legs are omitted. `captureStep` still emits that G1
 * (the firmware ignores a move to where it already is), but a segment with two
 * identical ends draws nothing and would still be counted in "N moves".
 *
 * PURE, and node-tested for its geometry: numbers in, numbers out, no clock, no
 * model, no machine. Derived from `passesFor`, which is what `stepsFor` builds
 * the commands from, so the map cannot draw a run different from the one that
 * would be sent.
 */
export function plannedSegments(plans: readonly Plan[], origin: Point): readonly PlannedSegment[] {
	const out: PlannedSegment[] = [];
	let where = origin;
	for (const plan of plans) {
		for (const pass of passesFor(plan, where)) {
			if (!samePoint(pass.at, pass.from)) {
				out.push({ kind: "travel", from: pass.at, to: pass.from, label: `travel to ${at(pass.from)}` });
			}
			out.push({ kind: "capture", from: pass.from, to: pass.to, label: pass.label, file: pass.file });
			where = pass.to;
		}
	}
	return out;
}

const samePoint = (a: Point, b: Point): boolean => a.x === b.x && a.y === b.y;

/**
 * One capture: position, settle, arm-and-excite, hold still for the recording.
 *
 * The order is the contract — the arm has to be queued before the move that
 * triggers it, and the wait has to be between the positioning move and the
 * arm, or the capture records the wrong ring. Both moves run at the plan's
 * speed; there is no separate travel feed to be a second number that means
 * "how fast the lab moves".
 *
 * SEVEN codes, not eight, and the pair that got fused is the point (#43). The
 * arm and the move it records are ONE `cmd.captureMove` — one entry in this
 * array, one `sendCode`, one request on the wire. They used to be two, and
 * `sendAll` stops at the first refusal, so an accepted `M956` followed by a
 * rejected `G1` ended the run with the board still armed: RRF documents no way
 * to cancel a pending capture, an A2 request is consumed by the next move and
 * by nothing else, and so the next move ANYONE made — a jog, a homing macro,
 * the start of a print — was written into this pass's file. Nothing in the
 * `finally` could have undone that, because there is no command to undo it
 * with; the only fix available is to make the gap unreachable, which is what
 * fusing does. See `cmd.captureMove` for the invariant and its firmware
 * citation.
 *
 * The M956's sample count and the G4 that follows it come from ONE
 * `CaptureTiming`, and so do the budget the run loop waits for the file in and
 * the deadline every one of these codes is sent with. That is the fix this
 * whole module was reshaped for: those used to be a setting and a run of
 * constants, and nothing related any of them to the move between them.
 */
function captureStep(pass: Pass, addr: AccelTarget, timing: CaptureTiming): Step {
	const feed = feedOf(pass.speed);
	return {
		codes: [
			cmd.absolute(),
			cmd.moveTo(xy(pass.from), feed),
			cmd.waitMoves(),
			cmd.dwell(SETTLE_MS),
			cmd.captureMove(addr, timing.samples, TRIGGER_ON_DECELERATION, pass.file, xy(pass.to), feed),
			cmd.waitMoves(),
			cmd.dwell(timing.dwellMs),
		],
		capture: { file: pass.file, budgetMs: timing.budgetMs },
		label: pass.label,
		expectPosition: pass.at,
		sendBudgetMs: timing.sendBudgetMs,
		// Zero: every capture step is preceded either by the shaper statement,
		// which does not move (and itself waited out the approach), or by
		// another capture, whose file wait ran the poll several times over.
		// There is no step here whose position could still be in flight.
		settleMs: 0,
	};
}

/**
 * The commands, from the same passes the map draws and the timings `plan`
 * already accepted.
 *
 * It takes the timed passes rather than re-deriving them, so there is no second
 * call to `passesFor` that could be handed a different origin, and no second
 * `captureTiming` that could be handed a different rate.
 *
 * EVERY plan prepends two steps. The arrival hands the carriage over at the
 * plan's start (`arriveStep`); then one step that does not move states the
 * shaper the passes are to be recorded through. Everything else is the pass
 * list, one capture step each.
 */
function stepsFor(
	plan: Plan,
	pre: Preconditions,
	timed: readonly TimedPass[],
	change: ToolChange,
	start: LegStart,
	origin: Point,
	accel: MmPerS2,
): readonly Step[] {
	const captures = timed.map((t) => captureStep(t.pass, pre.accel, t.timing));
	// The arrival FIRST, before the shaper, and for a tool change that order is
	// a firmware fact rather than a preference: a tool change runs `tpost<N>.g`,
	// which on this machine is exactly the file the Apply card writes an `M593`
	// line into (shaping/toolMacro.ts). Stating the shaper first would have it
	// overwritten by the change, and a baseline would be recorded through the
	// tool's own installed shaper — the #53 failure, reintroduced by the fix
	// for #51. A run with no tool change keeps the same order so there is one
	// shape of run: arrive, state the shaper, record.
	return [
		arriveStep(change, start, origin, topSpeed(plan), accel),
		shaperStep(plan, origin, ARRIVAL_SETTLE_MS),
		...captures,
	];
}

/**
 * One travel move — `G90`, the `G1`, `M400` — and the per-code deadline it must
 * be sent with, as ONE value.
 *
 * @invariant a-travel-move-carries-its-own-deadline
 * @rung 7  branded type — the brand is `unique symbol`-keyed and never
 *          exported, so an object literal is not assignable to `Travel` and the
 *          only producer is `travel`, which builds the codes and
 *          `sendBudgetMs` in one call from the same `to` and `speed`. Every
 *          travel `G1` in this file comes from it — the approach, a tool
 *          change's approach and a restore's return (a capture pass's
 *          positioning move is `captureStep`'s and is timed by
 *          `captureTiming`) — and both consumers take the pair whole, so a
 *          move cannot be sent under a deadline computed for a different
 *          distance or feed. The universal `x as unknown as T` escape is not
 *          counted against this rung
 * @why the first capture step used to be the approach (#256), at that pass's
 *      own speed and under a deadline sized for a move of no length. A Sweep's
 *      first pass is its slowest: 170 mm at 12.5 mm/s is 13.6 s against an
 *      11.8 s deadline, so a far park failed a run the machine was performing
 *      correctly
 */
declare const __travel: unique symbol;
type Travel = {
	readonly codes: readonly GcodeCommand[];
	readonly sendBudgetMs: number;
	readonly [__travel]: true;
};

/**
 * Where a travel move starts, which is what decides how long it may take.
 *
 *  - `known` — the carriage is at one of `from` (the found position; or, for a
 *    return, anywhere the plan can have left it). The deadline is the move's
 *    own time from the FARTHEST of them.
 *  - `after-tool` — a tool change goes out first, so the move starts from a
 *    dock the object model does not name and waits behind the change's
 *    macros. Its deadline is the tool change's, {@link TOOL_CHANGE_SEND_MS}.
 */
type TravelStart =
	| { readonly kind: "known"; readonly from: readonly Point[]; readonly accel: MmPerS2 }
	| { readonly kind: "after-tool"; readonly tool: GcodeCommand };

/**
 * The sole producer of a {@link Travel}: a straight XY move to `to` at `speed`.
 *
 * The derived deadline is {@link SEND_FLOOR_MS} plus `moveSeconds` over the
 * straight-line distance — the same shape as a capture step's
 * (`captureTiming`): the flat per-request budget as the floor, and the queued
 * work on top of it. A move of no length is the floor alone.
 */
function travel(start: TravelStart, to: Point, speed: MmPerS): Travel {
	const move = [cmd.absolute(), cmd.moveTo(xy(to), feedOf(speed)), cmd.waitMoves()];
	// The one mint: nothing else in this file writes the brand.
	const minted = (codes: readonly GcodeCommand[], sendBudgetMs: number): Travel => ({ codes, sendBudgetMs } as Travel);
	switch (start.kind) {
		case "after-tool":
			return minted([start.tool, ...move], TOOL_CHANGE_SEND_MS);
		case "known": {
			const farthest = mm(Math.max(0, ...start.from.map((p) => Math.hypot(to.x - p.x, to.y - p.y))));
			return minted(move, SEND_FLOOR_MS + Math.ceil(moveSeconds(farthest, speed, start.accel) * 1000));
		}
		default: {
			const unhandled: never = start;
			throw new Error(`unknown travel start: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * Hand the carriage over at the plan's start — picking the tool up first when
 * the run needs one. Every run's first step.
 *
 * WITH NO TOOL CHANGE it is the approach alone (#256): one straight move from
 * wherever the head was found, at the plan's top speed (Gabe, 2026-12-10: "yes
 * use fast travel speed for the first move"), so the first pass's own
 * positioning move has nowhere left to go and its deadline does not depend on
 * where the head was parked. The path is not checked against the envelope
 * (.claude/rules/architecture.md § Machine motion after a tool load).
 *
 * WITH A TOOL CHANGE it is one step, and the second half is what makes the
 * first safe. A tool change is real motion — `tfree`/`tpre`/`tpost` run, the
 * carriage goes to the dock and back, and RRF applies the new tool's G10
 * offsets on the way out — so after it the head is somewhere this UI has no
 * way to name: the dock is not in the object model. Every later step declares
 * the position it must START from, so a run whose first step left the carriage
 * in an unknown place would refuse itself. The approach makes the unknown
 * position knowable by COMMANDING one, in the new tool's own frame, at the
 * plan's own start.
 *
 * It is not a correction and it is not a rescue: nothing here reads where the
 * head ended up. It commands a point `plan` has already proved is inside the
 * envelope (`visitedPoints`), and the very next step's position check is what
 * decides whether the machine actually got there. A change that jammed halfway
 * ends the run before anything is armed, with the restore going out.
 *
 * A LATER LEG of the same run is the approach alone, whatever the tool: the
 * leg before it picked the head up and nothing gave it back in between, so
 * there is no `T` to send, and the move starts where that leg's plan ended.
 */
function arriveStep(change: ToolChange, start: LegStart, to: Point, speed: MmPerS, accel: MmPerS2): Step {
	// The tool goes out only at the run's first leg, and only when it changes.
	const select = start.kind === "found" && change.kind === "change" ? change.select : null;
	const leg = travel(
		select === null
			? { kind: "known", from: [start.at], accel }
			: { kind: "after-tool", tool: cmd.selectTool(select) },
		to,
		speed,
	);
	return {
		codes: leg.codes,
		label: select === null ? "move to start" : `select T${select}`,
		// Where the head IS, inside the envelope or not (#256): the run's found
		// position, or the end of the leg before this one.
		expectPosition: start.at,
		sendBudgetMs: leg.sendBudgetMs,
		// A first leg starts from a position that was read before anything
		// moved, so there is nothing to wait for. A later leg starts from where
		// the run itself just drove the head; the last capture wait normally
		// leaves the model caught up, and the budget makes that a retry rather
		// than a matter of when the last poll happened to land.
		settleMs: start.kind === "found" ? 0 : ARRIVAL_SETTLE_MS,
	};
}

/**
 * The shaper every run installs before it records anything.
 *
 * This step used to exist only for verify, and that omission was the worst bug
 * this module has had. A ring plan sent no `M593` at all, so a baseline was
 * recorded through whatever `tpost<N>.g` had installed — on 2026-08-23 that was
 * `M593 P"ei2" F52 S0.034`, and the fingerprint it produced was of the
 * SUPPRESSED machine: X 18.14 -> 14.94 Hz, Y 51.68 -> 14.83 Hz, the Y mode the
 * shaper is tuned to null simply gone. Both axes converging on ~15 Hz is the
 * signature. Nothing downstream could detect it, because the output of
 * fingerprinting a shaped machine looks exactly like the output of
 * fingerprinting an unshaped one.
 *
 * So the shape of the fix is not "add an `M593 P"none"` to ring". It is that a plan
 * kind may no longer be SILENT about the shaper: the switch is total and armed
 * with `never`, and a new plan kind cannot compile until someone has written
 * down what it measures through. Inheriting the machine's state is no longer
 * something a plan can do by saying nothing.
 *
 * The three answers, each decided rather than inherited:
 *
 *  - `ring` — OFF. A baseline is the machine's own modes; a notch tuned to one
 *    of them erases the very thing being measured.
 *  - `sweep` — OFF, for the same reason and one more. A sweep reads FORCED
 *    response across a speed ladder, and a shaper attenuates the drive at its
 *    own notch, so a shaped sweep draws a black band where the machine's
 *    loudest mode is. That is a picture of the shaper, not of the machine, and
 *    it is indistinguishable from a band the ladder never excited (#68).
 *  - `verify` — the CANDIDATE. Verify's whole question is "what is left with
 *    this shaper live", so it is the one run that must not be measured clean.
 *
 * What happens to the shaper AFTER the captures is `shaperAfter`'s answer,
 * and it is not the same for the three: a verify's prior shaper goes back, a
 * ring and a sweep leave shaping off (#258).
 */
function shaperStep(plan: Plan, at: Point, settleMs: number): Step {
	const spec = measuredThrough(plan);
	// The connector's own flat budget: one `M593` is one short code, and there
	// is nothing about this step for a number of its own to describe.
	const common = { expectPosition: at, sendBudgetMs: undefined, settleMs };
	return spec === null
		? { codes: [cmd.shapingOff()], label: "shaper none", ...common }
		: { codes: [cmd.inputShaping(spec)], label: `shaper ${spec.type}`, ...common };
}

/**
 * The shaper a plan measures through, as a value: `null` is `M593 P"none"`.
 *
 * Split out of `shaperStep` for #57, and the split is the point rather than a
 * refactor. A run now RECORDS what it measured through so a file can be read
 * months later, and there were two ways to get that string: ask this switch,
 * or write a second one beside the recorder. The second is the tripwire — the
 * same processing step duplicated at a second call site — and its failure mode
 * is a `tool0.json` labelled "shaping off" beside an `M593 P"ei2"` that was
 * really sent, which is a worse lie than the silence #57 is about. So the
 * command and the label come from ONE expression: `shaperStep` builds the
 * G-code from this, and the runner writes this into `Conditions.shaper`.
 *
 * The three answers, each decided rather than inherited (this is #53's switch,
 * moved, not a new decision):
 *
 *  - `ring` — OFF. A baseline is the machine's own modes; a notch tuned to one
 *    of them erases the very thing being measured.
 *  - `sweep` — OFF, for the same reason and one more. A sweep reads FORCED
 *    response across a speed ladder, and a shaper attenuates the drive at its
 *    own notch, so a shaped sweep draws a black band where the machine's
 *    loudest mode is — a picture of the shaper, not of the machine, and
 *    indistinguishable from a band the ladder never excited (#68).
 *  - `verify` — the CANDIDATE. Verify's whole question is "what is left with
 *    this shaper live", so it is the one run that must not be measured clean.
 *
 * Total with a `never` arm: a plan kind added without an answer to "what does
 * this measure through" does not compile.
 */
/**
 * The machine state a plan's captures will have been taken under, or null
 * where the question has no single answer.
 *
 * Built from the PLAN rather than from the settings the plan was made out of,
 * which is the same discipline `plannedCaptureCount` follows and for the same
 * reason: the operator can edit Settings between arming a run and its second
 * leg, and what a capture was recorded under is a fact about the move that was
 * sent, not about what the box says now. `accel` comes from the reading that
 * `planProcedure` refused or accepted — one travel acceleration reading, the
 * same number the capture window was computed from.
 *
 * A SWEEP returns null, and that is a real answer rather than a gap. A sweep
 * is one move at eight speeds, so there is no `speedMmPerS` that describes it;
 * and its captures deliberately never reach `aggregate` (ShapingCards returns
 * early on `kind === "sweep"`, because a median across speeds is a median of
 * eight different excitations). Nothing that consumes `Conditions` is reached
 * from a sweep, so inventing a speed for it would be a number recorded only to
 * make a type happy — and a plausible wrong number in a provenance is worse
 * than no provenance, because it can be COMPARED and will agree.
 */
export function conditionsOf(plan: Plan, accel: MmPerS2): Conditions | null {
	const ring = plan.kind === "verify" ? plan.ring : plan.kind === "ring" ? plan : null;
	if (ring === null) return null;
	return {
		shaper: measuredThrough(plan),
		accelMmPerS2: accel,
		speedMmPerS: ring.speed,
		distMm: ring.distMm,
		repeats: ring.repeats,
	};
}

export function measuredThrough(plan: Plan): ShaperSpec | null {
	switch (plan.kind) {
		case "verify":
			return plan.spec;
		case "ring":
		case "sweep":
			return null;
		default: {
			const unhandled: never = plan;
			throw new Error(`plan kind does not say what shaper it measures through: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

// --- the tool -----------------------------------------------------------------

/**
 * What a run does about the tool: nothing, or a change with its undo.
 *
 * A union rather than a tool number plus a flag, because "selected a tool and
 * has nothing to put back" and "put a tool back that it never selected" are
 * the two states this whole ticket is about, and neither has a spelling here.
 * `restore` sits in the same arm as `select` and is not optional, so a
 * procedure that picks a head up cannot be built without saying which head it
 * gives back — `-1` included, which is RRF's own word for none and a perfectly
 * good thing to have been holding.
 */
type ToolChange =
	| { readonly kind: "none" }
	| { readonly kind: "change"; readonly select: number; readonly restore: number };

/**
 * The change this run needs, from what the run FOUND rather than from what the
 * machine says now.
 *
 * `runPrior`, not `pre`, and that is the whole of the multi-leg answer. A
 * measure run is two legs, each planned from its own fresh reading, and by the
 * time leg 2 reads the machine the carriage is holding the tool leg 1 picked
 * up. Deciding from that reading would make leg 2 believe there was nothing to
 * put back and leave the operator's head in the dock, under a screen saying
 * the machine was restored.
 *
 * No change when the run's own tool is already mounted, which is the ordinary
 * case: the operator measures the head that is on the machine. RRF documents
 * `T<n>` on an already-active tool as doing nothing (reference/duet-gcode.md,
 * T), so this is not a shortcut past the firmware — it is what makes the
 * RESTORE right. A run that sent a no-op `T` would have nothing to undo and no
 * way to know that.
 */
function toolChangeFor(prior: RunPrior): ToolChange {
	return prior.tool === prior.mountedTool
		? { kind: "none" }
		: { kind: "change", select: prior.tool, restore: prior.mountedTool };
}

// --- restore ----------------------------------------------------------------

/**
 * The restore, the deadline it must be sent with, and what it does about the
 * shaper — one value. The deadline is here because the thing that makes the
 * restore slow is the same thing that makes it long: a restore that gives a
 * tool back is a dock cycle; one that only returns the head is one travel
 * move, and a three-minute deadline on that would hang a broken link for
 * three minutes at the end of every run. Both come from `travel`, with the
 * return's codes. `shaper` is here because the word the
 * run reports and the codes it sends are one decision (`shaperAfter`).
 */
type Restore = {
	readonly codes: readonly GcodeCommand[];
	readonly sendBudgetMs: number;
	readonly shaper: ShaperAfterRun;
};

/**
 * What a plan does about the shaper once its captures are in: the codes, and
 * the word for them.
 *
 * The mirror of `measuredThrough`, and total for the same reason — a plan kind
 * added without an answer to "what does this leave the shaper as" does not
 * compile.
 *
 *  - `ring`, `sweep` — NOTHING is sent, so shaping stays off. Owner ruling
 *    (Gabe, 2026-12-09, #258): the workflow's next act is applying a contender
 *    and verifying it, so putting the old shaper back is not wanted; the
 *    Applied row reads "none" for as long as the board reports shaping off
 *    (shaping/shapingOff.ts). The codes and the word are one arm, so a restore
 *    that reports "left off" cannot also carry an `M593`.
 *  - `verify` — the PRIOR shaper goes back. A verify installs an unproven
 *    candidate, and leaving that on the machine is the #53 follow-on.
 */
function shaperAfter(plan: Plan, prior: RunPrior): { readonly codes: readonly GcodeCommand[]; readonly shaper: ShaperAfterRun } {
	switch (plan.kind) {
		case "ring":
		case "sweep":
			return { codes: [], shaper: "left-off" };
		case "verify":
			return { codes: shaperRestore(prior.shaping), shaper: "put-back" };
		default: {
			const unhandled: never = plan;
			throw new Error(`plan kind does not say what it leaves the shaper as: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

function restoreFor(plan: Plan, prior: RunPrior, change: ToolChange, start: LegStart, accel: MmPerS2): Restore {
	const after = shaperAfter(plan, prior);
	// The TOOL first (when there is one to give back), and the shaper (a
	// verify's) after it — the mirror of the order the steps go out in, and
	// the same firmware fact: putting a tool back runs its `tpost<N>.g`, which
	// is where this app writes `M593` lines. Restore the shaper first and the
	// tool change overwrites it, leaving the machine on the head's own
	// installed shaper under a screen that says the operator's was put back.
	// For a ring or a sweep that same `tpost` line is the one thing that can
	// turn shaping back on here, and the screen's Applied row reads the board,
	// so it follows by itself.
	//
	// And back to where the carriage was FOUND, for EVERY run (Gabe,
	// 2026-12-10: "yes, return to the found position too") — the run took the
	// head to its plan's start and the operator did not leave it there, tool
	// change or none. The point is `prior.position`, the RUN's opening reading
	// and never this leg's own (Gabe, 2026-12-10: "A for 256") — wherever that
	// was, inside the envelope or not (#256) — and after a tool change it is
	// expressed in the frame of the tool that has just been put back.
	//
	// This is the restore of the WHOLE run as it stands when this leg is the
	// last one walked (`Procedure.#guarded`): a leg that hands over to another
	// never sends it.
	//
	// ONE return, whose start is the only thing the tool decides. With no tool
	// change the restore can go out from anywhere this leg got to — where it
	// started, the end of the plan, or part-way through a failed or cancelled
	// one — and every such place is on the plan's own path or on the approach
	// to it. Distance to a point is greatest at a corner, so the leg's start
	// and the plan's visited points bound it.
	const leg = travel(
		change.kind === "none"
			? { kind: "known", from: [start.at, ...visitedPoints(plan)], accel }
			: { kind: "after-tool", tool: change.restore < 0 ? cmd.deselectTool() : cmd.selectTool(change.restore) },
		prior.position,
		topSpeed(plan),
	);
	return { codes: [...leg.codes, ...after.codes], sendBudgetMs: leg.sendBudgetMs, shaper: after.shaper };
}

/**
 * The commands that put the shaper back to what the object model reported
 * before the run — a VERIFY's restore, and nothing else's (`shaperAfter`).
 *
 * Three cases, in order of fidelity. A shaper this build knows by name is
 * restored by name, so the board's own F/S round-trip exactly. Anything else —
 * `custom`, or a name from a firmware newer than this UI — is restored from
 * the impulse train the board itself reported, which reproduces it whatever it
 * was called. Only a shaper that reports no usable train falls back to
 * switching shaping off, because there is nothing to put back and leaving the
 * candidate under test in place would be worse than a clean disable.
 */
function shaperRestore(prior: Shaping): readonly GcodeCommand[] {
	if (prior.type === "none") return [cmd.shapingOff()];
	if (isNamedShaper(prior.type) && Number.isFinite(prior.frequency) && prior.frequency > 0 && Number.isFinite(prior.damping)) {
		return [cmd.inputShaping({ type: prior.type, F: hz(prior.frequency), S: prior.damping })];
	}
	return [customFrom(prior) ?? cmd.shapingOff()];
}

const isNamedShaper = (type: string): type is ShaperType => (SHAPER_TYPES as readonly string[]).includes(type);

/**
 * Rebuild M593's custom form from the train the board reported.
 *
 * The object model carries every impulse: `amplitudes` sums to 1 and `delays`
 * starts at 0. M593's H and T are the complements of exactly those two facts —
 * H omits the last amplitude (the firmware derives it) and T omits the first
 * delay (it is zero) — so the spec is the reported train with one entry
 * dropped off each end, and `cmd.inputShaping` re-derives what it dropped.
 * A train that does not satisfy the builder's own rules yields null rather
 * than a half-formed command.
 */
function customFrom(prior: Shaping): GcodeCommand | null {
	const n = prior.amplitudes.length;
	if (n < 2 || prior.delays.length !== n) return null;
	if (!prior.amplitudes.every(Number.isFinite) || !prior.delays.every(Number.isFinite)) return null;
	try {
		return cmd.inputShaping({
			type: "custom",
			H: prior.amplitudes.slice(0, -1),
			T: prior.delays.slice(1).map(seconds),
		});
	} catch {
		return null;
	}
}

// --- running ----------------------------------------------------------------

type Clock = { readonly sleep: (ms: number) => Promise<void>; readonly now: () => number; readonly cancelled: () => boolean };

const realSleep = (ms: number): Promise<void> => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

const describe = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const at = (p: { readonly x: number; readonly y: number }): string => `X${p.x.toFixed(2)} Y${p.y.toFixed(2)}`;

/**
 * Send commands in order, stopping at the first refusal.
 *
 * Returns the rejection rather than throwing it, because both callers have to
 * keep going: the step loop turns it into a `failed` event, and the restore
 * has to be able to report a broken link without the throw escaping the
 * generator's `finally` and replacing whatever went wrong first.
 *
 * The rejection NAMES THE CODE, and that is not a nicety. A capture step is
 * eight codes; on 2026-08-23 three rounds of diagnosis were spent on "POST
 * http://duet3/machine/code: signal timed out", which is true of all eight and
 * identifies none of them. The code is captured as a plain `String` here so no
 * `GcodeCommand` escapes into the message path (`shaping-motion-only-via-
 * procedure`) — what the caller gets is a sentence, not a sendable value.
 *
 * `budgetMs`, when the step has one, is that step's per-call deadline and goes
 * to every code in it. Undefined leaves each send exactly as it was.
 *
 * @invariant a-halted-run-sends-nothing-more
 * @rung 6  choke-point — this is the only caller of `sendCode` a run has
 *          (`readSampleRate` below is a report, sent before a run exists), it
 *          takes `halted` as a REQUIRED argument, and it asks before EVERY
 *          code. So a stop that arrives between two codes of one step, or
 *          between two codes of the restore, is honoured at the next code
 *          rather than at the next step. The one send it cannot recall is the
 *          code already on the wire
 * @why ABORT exists to stop motion, and both a step and a restore are several
 *      codes with moves among them. Checking only between steps would let the
 *      rest of a step out behind the abort
 * @debt held by this file having one sender, which is inspection plus the
 *       `sendCode(` fence (test/shaping-motion-fence.test.ts) keeping every
 *       OTHER shaping file out. Promote by handing `run` a connector wrapper
 *       that refuses once halted, so a second send site inside this file
 *       would be stopped too
 */
type SendFailure = { readonly failed: unknown; readonly code: string };

async function sendAll(
	conn: RunConnector,
	codes: readonly GcodeCommand[],
	halted: () => boolean,
	budgetMs?: number,
): Promise<SendFailure | null> {
	const opts = budgetMs === undefined ? undefined : { timeoutMs: budgetMs };
	for (const code of codes) {
		if (halted()) return null;
		try {
			await conn.sendCode(code, opts);
		} catch (err) {
			return { failed: err, code: String(code) };
		}
	}
	return null;
}

/** A send failure as a sentence: which code, then what the transport said. */
const describeSend = (failure: SendFailure): string => `${failure.code}: ${describe(failure.failed)}`;

/**
 * Is the carriage where this step needs it to be? Returns the sentence to put
 * in the failure, or null when it is.
 *
 * Reads through the SAME `planarPosition` the preconditions did, so "where is
 * X" has one answer. An axis that has stopped reporting a homed position is a
 * mismatch too: an unknown position is not a matching one.
 */
function positionMismatch(om: ObjectModel, expect: Point): string | null {
	const x = planarPosition(om, "X");
	const y = planarPosition(om, "Y");
	if (x === null || y === null) return "the machine is no longer reporting a homed X/Y position";
	if (Math.abs(x - expect.x) > POSITION_TOLERANCE_MM || Math.abs(y - expect.y) > POSITION_TOLERANCE_MM) {
		return `the carriage is at ${at({ x, y })} but this step starts at ${at(expect)}`;
	}
	return null;
}

type CaptureWatch = {
	readonly file: string;
	readonly path: string;
	/**
	 * The board's completed-run count when this watch opened.
	 *
	 * A `number`, never `number | null`. A watch that could not state what the
	 * counter read has nothing to compare against, and the only honest thing to
	 * do with one is refuse — so `beginWatch` answers `no-counter` instead of
	 * building it, and no code below has to ask whether the baseline is
	 * knowable.
	 */
	readonly runsBefore: number;
	readonly accel: AccelTarget;
	/** How long this capture has to appear AND finish — carried on the watch
	 *  rather than passed alongside it, so `awaitCapture` cannot be called with
	 *  a budget belonging to a different capture, or with none. */
	readonly budgetMs: number;
};

/**
 * What `beginWatch` found: a step that records nothing, a board that cannot
 * prove a capture, or the watch itself.
 *
 * Three cases rather than a nullable watch, because "this step has no capture"
 * and "this board has no run counter" are opposite answers, and collapsing
 * them would send a recording step's codes to a board that could never prove
 * it recorded.
 */
type WatchResult =
	| { readonly kind: "none" }
	| { readonly kind: "no-counter" }
	| { readonly kind: "watch"; readonly watch: CaptureWatch };

type CaptureOutcome =
	| { readonly ok: true; readonly csv: string }
	| { readonly ok: false; readonly cancelled: true }
	| { readonly ok: false; readonly cancelled: false; readonly reason: string };

/** The sentence for a board that is not reporting
 *  an accelerometer run counter (`boards[].accelerometer.runs` on RRF 3.6,
 *  `sensors.accelerometers[].runs` on 3.7). Stated once, here, because it is the same
 *  fact whichever step first notices it. */
function noCounter(accel: AccelTarget): string {
	return `the board is not reporting an accelerometer run counter for P${accelLabel(accel)}, `
		+ "so a finished capture cannot be told from a file that is still being written";
}

/**
 * The board's completed-run count at this address, or null when it is not
 * reporting one.
 *
 * Parse, don't trust, for the same reason `travelAcceleration` does it: the
 * declared type says `number`, but the live d99fn patch route never meets
 * `conformModelKey`, so the declaration is a claim the store does not enforce.
 */
function runsOf(om: ObjectModel, accel: AccelTarget): number | null {
	const raw: unknown = accelerometerOf(om, accel)?.runs;
	return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

/**
 * Open the watch for a step, reading the baseline its run counter will be
 * measured against.
 *
 * There is deliberately no pre-listing of the capture directory here any more.
 * It existed so that a name ABSENT beforehand could stand in for proof, and
 * that shortcut is what let a run proceed off a file the board had only just
 * created; every capture now waits for the counter, which subsumes it — a name
 * decides nothing at all now, new or not. Dropping it also removes one request
 * per capture from a server that has very few to give.
 */
function beginWatch(om: ObjectModel, accel: AccelTarget, expect: CaptureExpectation | undefined): WatchResult {
	if (expect === undefined) return { kind: "none" };
	const runsBefore = runsOf(om, accel);
	if (runsBefore === null) return { kind: "no-counter" };
	return {
		kind: "watch",
		watch: { file: expect.file, path: `${CAPTURE_DIR}/${expect.file}`, runsBefore, accel, budgetMs: expect.budgetMs },
	};
}

/**
 * The size of one file in the capture directory, or null when it is not usably
 * there.
 *
 * A listing that failed reads as null, which is the strict answer: a directory
 * we could not read is not an empty directory, and it is never evidence of
 * anything. An entry without a usable size reads as null for the same reason —
 * "the board did not say how big it is" must not be allowed to look like "the
 * board says it has stopped growing".
 */
async function captureSize(conn: RunConnector, file: string): Promise<number | null> {
	try {
		const entry = (await conn.list(CAPTURE_DIR)).find((e) => e.type === "f" && e.name === file);
		if (entry === undefined) return null;
		return typeof entry.size === "number" && Number.isFinite(entry.size) ? entry.size : null;
	} catch {
		return null;
	}
}

/**
 * Why a capture is not readable yet. Each value is a different job for the
 * operator and carries its own sentence in `reasonFor`.
 */
type Waiting = "absent" | "ran-without-file" | "growing" | "stale" | "truncated";

/** `read` is the one value that unlocks the download; everything else is a
 *  reason to keep waiting. `truncated` is not in `Gate` because it is only
 *  knowable once the bytes are in hand. */
type Gate = "read" | Exclude<Waiting, "truncated">;

/**
 * The decision, as a total function of the three things a poll can establish.
 *
 * A size of zero is a file that was created, not one that was written. A size
 * that moved since the previous poll is a dump still in flight. Two equal,
 * non-zero readings is the directory itself saying the writing has stopped —
 * the question "has the dump finished?" asked rather than inferred.
 *
 * The run counter answers a different question, IDENTITY: M956 overwrites, so
 * a settled file of the right name may be last week's, and only a counter that
 * has moved since this watch opened says the board ran for us.
 */
function gateFor(size: number | null, previousSize: number | null, completed: boolean): Gate {
	if (size === null) return completed ? "ran-without-file" : "absent";
	if (size <= 0 || size !== previousSize) return "growing";
	return completed ? "read" : "stale";
}

/** One sentence per reason, exhaustively. A state added without one is a
 *  compile error rather than a capture misreported as "never appeared". */
function reasonFor(waiting: Waiting, watch: CaptureWatch): string {
	const within = `${(watch.budgetMs / 1000).toFixed(1)} s`;
	switch (waiting) {
		case "absent":
			return `no capture named ${watch.file} appeared in ${CAPTURE_DIR} within ${within}`;
		case "ran-without-file":
			return `the board finished a capture but ${watch.file} never appeared in ${CAPTURE_DIR} within ${within}`;
		case "growing":
			return `${watch.file} appeared in ${CAPTURE_DIR} but was still being written ${within} later — its size was still changing`;
		case "stale":
			return `${watch.file} is in ${CAPTURE_DIR} but the board never reported a finished capture within ${within}, so that file is not this one`;
		case "truncated":
			return `${watch.file} was downloaded without the "Rate n, overflows n" line the board writes last, so it was still incomplete after ${within}`;
		default: {
			const unhandled: never = waiting;
			throw new Error(`unhandled capture state: ${String(unhandled)}`);
		}
	}
}

/**
 * Wait until the board has PROVED it wrote this capture, then hand back its
 * text.
 *
 * @invariant a-capture-is-proved-not-named
 * @rung 6  choke-point over a total decision — this is the only route from a
 *          step to a capture's text: the download call lives inside this
 *          function, the `capture` event carries what it returns and nothing
 *          else, and the only value that reaches that call is the `read` arm
 *          of `gateFor`, a total function of (size, previous size, counter
 *          moved). Three proofs have to line up and none of them is a name.
 *          The DIRECTORY says the file has stopped growing (two equal,
 *          non-zero sizes). The OBJECT MODEL says the board finished a run
 *          since this watch opened, which is what dates the file to this pass
 *          rather than to last week's. The BYTES carry the
 *          `Rate n, overflows n` line RRF writes last, checked through
 *          `parseCapture` — the same parser the fitter is gated on, so there is
 *          no second idea in this codebase of what a complete capture looks
 *          like. Every other state is a `Waiting`, and `reasonFor` is an
 *          exhaustive switch with a `never` arm, so a state added without its
 *          own sentence stops compilation. Not rung 7: `Gate` is a string
 *          union, so a wrong edit inside `gateFor`'s three lines still
 *          compiles — what the types hold is that there is exactly one such
 *          place and that no caller can reach a capture around it
 * @why RRF creates the file and then streams the samples into it off the CAN
 *      toolboard, so the directory entry exists long before its contents do.
 *      On 2026-08-23 a sweep took the name as proof, accepted pass 1 while the
 *      board was still writing it, and pass 2's M956 queued behind that write
 *      until the run died one capture in. A name proves a file was CREATED and
 *      says nothing about whether a capture FINISHED — and a half-written file
 *      fits to a confident, wrong frequency
 *
 * The budget comes off the WATCH, which got it from the same `CaptureTiming`
 * that sized the M956. A flat budget was a false failure waiting for a longer
 * recording: at 5,700 samples the file legitimately cannot exist for 4.2 s, and
 * "no capture appeared" would have been reported for a run that was working.
 */
async function awaitCapture(conn: RunConnector, om: () => ObjectModel, watch: CaptureWatch, clock: Clock): Promise<CaptureOutcome> {
	const deadline = clock.now() + watch.budgetMs;
	// Sticky: `runs` only ever climbs, so a tick seen at any poll stays true
	// even if the boards subtree is momentarily unreadable afterwards.
	let completed = false;
	let previousSize: number | null = null;
	let waiting: Waiting = "absent";
	for (;;) {
		if (clock.cancelled()) return { ok: false, cancelled: true };

		const size = await captureSize(conn, watch.file);
		const runsNow = runsOf(om(), watch.accel);
		completed ||= runsNow !== null && runsNow > watch.runsBefore;

		const gate = gateFor(size, previousSize, completed);
		previousSize = size;
		if (gate === "read") {
			const csv = await conn.download(watch.path);
			// ONLY a missing trailer means "not finished yet". A capture with
			// overflows, or one with no samples at all, is a COMPLETE file with
			// a different problem: waiting for those to improve would burn the
			// budget and then report the wrong thing, so they go on to the
			// fitter, which has a sentence for each.
			const parsed = parseCapture(csv);
			if (parsed.ok || parsed.error.kind !== "no-trailer") return { ok: true, csv };
			waiting = "truncated";
		} else {
			waiting = gate;
		}

		if (clock.now() >= deadline) return { ok: false, cancelled: false, reason: reasonFor(waiting, watch) };
		await clock.sleep(CAPTURE_POLL_MS);
	}
}
