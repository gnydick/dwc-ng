/**
 * The words the Shaping screen says: a `Refusal`, a step's state, and what the
 * primary action is about to do.
 *
 * Separated from the cards for two reasons. It is a pure function over a closed
 * union, so node can test every variant without a DOM; and it is ONE table, so
 * the Capture card's inline refusal and the status card's disabled-button
 * reason cannot say different things about the same machine state.
 *
 * @invariant every-refusal-has-copy
 * @rung 7  totality — `refusalText` switches on the discriminant with a `never`
 *          arm and no default, so a variant added to `Refusal` stops
 *          compilation here until someone has written its sentence. That is not
 *          hypothetical: work item C added `not-measurable` after this table was
 *          specified, and the `never` arm is what turned a missing row into a
 *          compile error rather than a button that renders the empty string
 * @why a control disabled with no reason is worse than a control that is not
 *      there — the operator cannot tell a refusal from a bug, and the whole
 *      point of returning `Refusal` as DATA rather than a boolean was that the
 *      reason survives to the screen
 *
 * Nothing here decides anything. Each sentence restates a verdict the procedure
 * already reached (shaping/preconditions.ts, shaping/procedure.ts); the UI adds
 * no gate of its own, because the firmware and the planner are the authorities
 * on whether the machine may move.
 */
import { ACCEL_DIR } from "./captures.ts";
import { RESULTS_PATH } from "./results.ts";
import { cmd } from "../control/commands.ts";
import { type Configured, type MeasuredAxis, toolMacroPath, type ToolRow } from "./toolMacro.ts";
import type { Applied } from "./shapingOff.ts";
import type { Liveness, Rescan } from "./captures.ts";
import type { Fingerprint } from "./engine/fit.ts";
import type { Caveat } from "./evidence/caveat.ts";
import type { Refusal } from "./preconditions.ts";
import type { Provenance, Supersede } from "./evidence/evidence.ts";
import type { StepBlock, StepNeed, StepStatus } from "./steps.ts";
import type { MotionOutcome, MotionState, ShaperLeft } from "./motionRun.ts";
import type { StoppedBy } from "../control/machineAbort.ts";
import type { RunKind, RunRequest } from "./runPlan.ts";
import type { BatchPurpose } from "../compose/shapingService.ts";
import type { ApplyHow, ApplyIntent, ApplyState } from "./applyRun.ts";
import type { SweepState } from "./sweepRun.ts";

/**
 * "X" -> "X"; "XY" -> "X and Y". The refusal carries the letters that failed
 * rather than a sentence, so this is where they become one.
 */
function axisList(axes: string): string {
	const letters = [...axes];
	if (letters.length <= 1) return axes;
	return `${letters.slice(0, -1).join(", ")} and ${letters[letters.length - 1]!}`;
}

/**
 * One sentence per refusal, in the operator's vocabulary and in the imperative
 * where there is something to do about it.
 *
 * A note on `stale`, which is the one variant that is NOT the operator's
 * problem. `planProcedure` returns it when the reading a plan was built from is
 * older than two seconds, or when the envelope was redrawn between the read and
 * the plan. Both are fixed by reading again, which the caller can simply do —
 * so a card should re-read and re-plan rather than print this at somebody. The
 * sentence exists because the union is closed and every arm must be
 * answerable, and because a re-read that ALSO comes back stale (a machine that
 * started moving in between) is a real thing to say out loud.
 *
 * The status card cannot reach it at all: its gate calls `Preconditions.read`,
 * which is a fresh read by construction and has no stale arm to return.
 */
export function refusalText(r: Refusal): string {
	switch (r.kind) {
		case "not-idle":
			return `machine is busy (${r.status})`;
		case "not-homed":
			return `home ${axisList(r.axes)} first`;
		case "no-accelerometer":
			// The empty address is the one case that does not come from a reading:
			// it is a tool with no `accelByTool` entry at all, so there is no
			// sensor to have failed to find. Naming an address that was never
			// chosen would send the operator looking for hardware.
			return r.addr === ""
				? "no accelerometer chosen for this tool — pick one in Settings › Input shaping"
				: `no accelerometer at ${r.addr} — check Settings › Input shaping`;
		case "firmware-unknown":
			// Which M955/M956 form to send depends on the firmware, and the board's
			// own report is the only evidence of it — so without one nothing is
			// addressed at all, and the sentence says what was (not) seen.
			return r.reported === ""
				? "the board has not reported its firmware version yet"
				: `firmware version "${r.reported}" is not one this build can read`;
		case "one-per-board":
			// 3.7 only. The setting's device half cannot be anything but 0 there,
			// so the sentence gives the one address that board has.
			return `RRF 3.7 has one accelerometer per board — set ${String(r.board)}.0, not ${r.stored}, in Settings › Input shaping`;
		case "no-envelope":
			return "set the motion envelope in Settings › Input shaping";
		case "head-outside-envelope":
			// Where the head IS, and the only thing that fixes it. These coordinates
			// are a fact about the machine right now rather than about a run, so the
			// sentence says "parked" and states them in the present tense — the
			// operator can walk over and read the same two numbers off the DRO. The
			// remedy is a MOVE, and no setting on this screen is one.
			return `the head is parked at X${r.point.x.toFixed(1)} Y${r.point.y.toFixed(1)}, outside the envelope — move it into the box and try again`;
		case "plan-leaves-envelope":
			// Where the RUN would go, which is a corner the machine has not been to.
			// Both remedies, because either is legitimate and nothing here can tell
			// which the operator meant: the move is too long for the box, or the box
			// is drawn too small for the move.
			return `test would leave the envelope at X${r.point.x.toFixed(1)} Y${r.point.y.toFixed(1)} — shorten the move or redraw the envelope in Settings › Input shaping`;
		case "stale":
			return "the machine moved while this was being set up — try again";
		case "not-measurable":
			// No payload to name the offending field with, so it names all three
			// and the condition they share. The Capture card renders this beside
			// the very inputs it is talking about. Samples are no longer among
			// them: the tool derives the recording from the motion.
			return "nothing to measure — distance, speed and repeats must all be above zero";
		case "no-acceleration":
			// The remedy is a machine one, so the sentence names the setting
			// rather than the object-model key it is read from.
			return "the machine is not reporting a travel acceleration — set one with M204 and try again";
		case "no-sample-rate":
			return "the accelerometer did not report a sampling rate — check the board's M955 configuration";
		case "tool-unknown":
			// A machine fact and a connection fact at once, so the sentence names
			// the thing that is missing rather than a remedy this screen could be
			// wrong about. Nothing on the Shaping screen sets it.
			return "the machine is not reporting which tool is on the carriage — reconnect and try again";
		case "no-such-tool":
			// The tool is named because the operator chose it: the shaping screen
			// is per-tool, and the fix is to pick a head this machine has or to
			// define it in config.g.
			return `this machine does not have a tool ${r.tool} — pick another head, or define it in config.g`;
		case "capture-too-long":
			// Both numbers, because the ratio is what says how much slower the
			// run is than the board can record — and the remedy follows from it.
			return `this run would record ${r.samples} samples per pass and the board accepts ${r.max} — shorten the move or raise the speed`;
		default: {
			const unhandled: never = r;
			throw new Error(`unknown refusal: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/* ---------------------------------------------------- the workflow's words */

/**
 * What a step is waiting for, as the one sentence beside its button.
 *
 * These used to be assembled in steps.ts while the refusal sentences lived
 * here, which was a @debt on that module: two places to look for the screen's
 * words. They are here now, and the promotion bought more than tidiness —
 * `StepBlock` is a closed union, so this switch has a `never` arm and a block
 * kind added without a sentence is a compile error, the same rung
 * `refusalText` sits at.
 *
 * `none` is a sentence too. An available step SAYS it is available rather than
 * saying nothing, because the slot beside every button has to be the same
 * height whichever state it is in — this card is watched while the machine
 * works, and a note appearing must not move the rows under it.
 */
export function stepNoteText(b: StepBlock, caveats: readonly Caveat[] = []): string {
	switch (b.kind) {
		case "none":
			// An available step whose evidence has STATED LIMITS does not read as
			// clean. Saying "ready" over a caveated fingerprint is precisely the
			// confident wrong action this layer exists to prevent, and it is why
			// this arm takes the caveats rather than being a constant.
			return caveats.length === 0 ? "ready" : caveatText(caveats[0]!);
		case "unusable":
			return caveatText(b.caveat);
		case "superseded":
			return supersedeText(b.cause);
		case "run-failed":
			return b.why;
		case "machine":
			return refusalText(b.refusal);
		case "input":
			return NEED_NOTE[b.need];
		case "off-screen":
			// The card is not on the screen at all, and the remedy is to put it
			// there — so the sentence is the imperative, not a description.
			return `add the ${b.owner} card to this screen`;
		case "not-built":
			// The card IS there and still cannot do it. Today that means the run
			// control has not been written yet; it stops being said the moment
			// that card calls `offer`. Distinguishing this from the line above
			// is the whole reason this union exists: one sentence for both is
			// what made a missing feature read as a broken one.
			return `the ${b.owner} card cannot run this yet`;
		case "busy":
			return "working…";
		default: {
			const unhandled: never = b;
			throw new Error(`unknown step block: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * What changed under a measurement, and therefore what to do about it.
 *
 * Each sentence says WHY the change matters rather than only that it happened:
 * "the tool changed" is a fact the operator already knows, and "carriage mass
 * is what moves the frequency" is the reason it invalidates the reading.
 */
export function supersedeText(s: Supersede): string {
	switch (s.kind) {
		case "tool-changed":
			return `this was measured on T${s.was} and T${s.now} is selected now — carriage mass is what moves the frequency, so measure again`;
		case "shaper-changed":
			return `the shaper changed from ${s.was} to ${s.now} since this was measured — a baseline taken through a shaper describes the suppressed machine, not this one`;
		case "accel-changed":
			return `this was measured at ${s.was.toFixed(0)} mm/s² and the machine is set to ${s.now.toFixed(0)} now — acceleration decides which mode dominates`;
		default: {
			const unhandled: never = s;
			throw new Error(`unknown supersede cause: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * Where a measurement came from, said to somebody deciding whether to act on
 * it.
 *
 * Total over `Provenance` with a `never` arm, for the reason every table in
 * this file is: an arm added without a sentence would render as the empty
 * string in an armed confirm, and an armed confirm with no words is a dialog
 * that asks the operator to agree to nothing.
 *
 * Only the three unattributable arms are ever shown — `measured` reaches
 * `verdictOf` as `sound` or `caveated` and never routes through here — but it
 * gets a sentence anyway rather than a thrown error or an empty string,
 * because a table that is total for three of four arms is a table someone will
 * eventually call on the fourth.
 *
 * Each one names the ACTION, not just the state. "This cannot be checked" is
 * information; "measure this tool to get a checkable one" is what the operator
 * came for.
 */
export function provenanceText(p: Provenance): string {
	switch (p.kind) {
		case "measured":
			return `measured ${p.at} at ${p.under.accelMmPerS2.toFixed(0)} mm/s², ${p.under.speedMmPerS.toFixed(0)} mm/s over ${p.under.distMm.toFixed(0)} mm${p.under.shaper === null ? ", shaping off" : ` through ${cmd.inputShaping(p.under.shaper)}`}`;
		case "assembled":
			return `${p.n === 1 ? "this is one capture" : `these are ${p.n} captures`} gathered from the card by hand, so nothing records the tool, the shaper or the acceleration they were taken under — the numbers are real, they just cannot be checked against the machine in front of you`;
		case "loaded":
			return `this came from ${p.path} rather than from a run on this machine, so nothing records the conditions it was taken under`;
		case "unknown":
			return `${p.why} — so this cannot be checked against the machine in front of you`;
		default: {
			const unhandled: never = p;
			throw new Error(`unknown provenance: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * Why the fitter turned a capture away, in the operator's terms.
 *
 * Total over `NoFit["reason"]` with a `never` arm: a fitter that learns a new
 * way to refuse cannot ship without a sentence explaining it, which is the
 * exact hole that let ten `short-decay` refusals pass unmentioned.
 */
function refusalReasonText(c: Extract<Caveat, { kind: "fits-refused" }>): string {
	switch (c.reason) {
		case "damping-out-of-range":
			// The one with a checkable number behind it.
			return `the ring died in ${c.cyclesFit === null ? "under two" : c.cyclesFit.toFixed(1)} cycles, short of the two a fit needs; that is the ζ ${c.cap.toFixed(4)} ceiling, arithmetic rather than noise`;
		case "short-decay":
			return `the ring did not last long enough to fit${c.cyclesFit === null ? "" : ` (${c.cyclesFit.toFixed(1)} cycles)`}, so a faster or longer move would excite it harder`;
		case "short-window":
			return "the recording ended before the ring did, so raise the sample count or shorten the move";
		case "below-floor":
			return "nothing rang above the noise floor, so the stop was too gentle to excite this axis";
		default: {
			const unhandled: never = c.reason;
			throw new Error(`unknown no-fit reason: ${String(unhandled)}`);
		}
	}
}

const NEED_NOTE: Record<StepNeed, string> = {
	fingerprint: "nothing measured yet",
	candidates: "nothing ranked yet",
	recommendation: "nothing to apply yet",
};

/**
 * The chip on a step's row: three or four characters that say which of the
 * seven states it is in, so the list can be read down without reading every
 * sentence.
 *
 * Every one of these is at most seven characters, and the slot they share is
 * sized against the longest — the mistake the source chips made was sizing a
 * fixed-width chip against the SHORTEST string it could hold and ellipsing the
 * rest.
 */
export function stepStatusText(s: StepStatus): string {
	switch (s) {
		case "done":
			return "done";
		case "next":
			return "next";
		case "ready":
			return "ready";
		case "blocked":
			return "blocked";
		case "off-screen":
			return "no card";
		case "not-built":
			return "not yet";
		case "busy":
			return "working";
		default: {
			const unhandled: never = s;
			throw new Error(`unknown step status: ${String(unhandled)}`);
		}
	}
}


/**
 * What a batch fingerprint run came to, in the sentence the Decay card shows.
 *
 * Here rather than in the card, and tested, because of the one clause that
 * carries weight: **how many of how many contributed**. `aggregate` takes the
 * median of the fits that SUCCEEDED, so a capture the fitter declined is
 * absent from the numbers and present in the file — and a fingerprint from 11
 * of 12 looks exactly like one from 12 of 12 unless this says which it is.
 *
 * That case WAS real on Gabe's own baseline run: the band-mask estimator
 * declined `ring1_Xp1.csv` as `short-decay` while its five identical siblings
 * passed. GIT_33 replaced the estimator and all twelve now fit, so his first
 * fingerprint is a complete one. The clause stays because the reason it was
 * needed has not gone anywhere — a capture that ran short, a tool bumped
 * mid-run, an axis that did not ring — and a partial fingerprint still has to
 * read as one.
 *
 * The remainder clause appears only when there IS a remainder. A complete
 * aggregate that mentions captures it excluded reads as a partial one — the
 * same confusion inverted.
 */
export function batchSummaryText(contributed: number, total: number, fingerprint: Fingerprint): string {
	const axis = (name: "X" | "Y"): string => {
		const mode = fingerprint[name];
		return mode === null ? `${name} —` : `${name} ${mode.f.toFixed(1)} Hz ζ ${mode.zeta.toFixed(3)}`;
	};
	const missed = total - contributed;
	const rest = missed === 0
		? ""
		: ` ${missed === 1 ? "One capture" : `${missed} captures`} did not fit and ${missed === 1 ? "is" : "are"} excluded from the medians.`;
	return `Fitted ${contributed} of ${total} captures — ${axis("X")} · ${axis("Y")}.${rest}`;
}

/**
 * What the sweep card says while a sweep is being built, and afterwards.
 *
 * A `never` arm and no default, exactly like `refusalText`: a state added to
 * `SweepState` stops compilation here until someone has written its sentence,
 * because a card whose status line silently renders "" is indistinguishable
 * from one that is broken.
 *
 * The idle sentence is where the PHYSICS is stated, and its direction is the
 * one thing on this card that must not be got wrong. Forced vibration FOLLOWS
 * the speed — the motors' full-step rate is speed × steps/mm — so it draws a
 * ridge that climbs as the carriage goes faster, and no shaper can move it.
 * Ringing sits at ONE frequency whatever the speed and draws a vertical stripe,
 * and that is the only thing shaping can cancel.
 */
export function sweepStateText(state: SweepState): string {
	switch (state.kind) {
		case "idle":
			return "Pick a run and build its heat map. A ridge that climbs with speed is the motors' full-step rate — speed × steps/mm — and no shaper can move it. A stripe at one frequency whatever the speed is a structural mode, which is what shaping cancels.";
		case "loading":
			return `Reading ${state.done + 1} of ${state.total}: ${state.file}`;
		case "computing":
			return `Transforming ${state.total} captures — one spectrum per speed.`;
		case "built": {
			const missed = state.rows - state.analysed;
			const rest = missed === 0
				? ""
				: ` ${missed === 1 ? "One capture holds" : `${missed} captures hold`} too little constant-velocity motion to transform and ${missed === 1 ? "is" : "are"} drawn empty.`;
			return `${state.family}: ${state.analysed} of ${state.rows} speeds, held for T${state.tool}.${rest} Nothing is written to the card until you save it.`;
		}
		case "saving":
			return `Writing T${state.tool}'s results…`;
		case "saved":
			return `Saved. T${state.tool}'s results file now carries this sweep.`;
		case "failed":
			return state.why;
		default: {
			const unhandled: never = state;
			throw new Error(`unknown sweep state: ${String(unhandled)}`);
		}
	}
}

/**
 * Which of the three collections the Decay card's list is showing.
 *
 * Three genuinely different things rather than one list with tags: what a
 * tool's results file records, what the board's SD card holds, and what the
 * operator dragged in this session.
 */
export type CaptureSource = "tool" | "board" | "imported";

/**
 * What a source chip reads.
 *
 * The tool source NAMES ITS TOOL — `T0`, not `Tool`. Reported by Gabe,
 * 2026-08-23: a tool row says `ring1_Xp0.csv` with nothing on it saying whose
 * session it belongs to, and on a four-head machine that is the one fact the
 * list was missing. On the CHIP rather than in a per-row column, for two
 * reasons: every row under this chip belongs to the same tool, so a column
 * would repeat one word twelve times; and a seventh column would push the
 * captures table — already the widest thing on the card — past the width the
 * screen gives it. The chip is a declared 22u whatever it says, so naming the
 * tool moves nothing beside it.
 *
 * A `never` arm and no default, like `refusalText`: a fourth source stops
 * compilation here until someone has named it.
 */
export function captureSourceLabel(source: CaptureSource, tool: number): string {
	switch (source) {
		case "tool":
			return `T${tool}`;
		case "board":
			return "Board";
		case "imported":
			return "Imported";
		default: {
			const unhandled: never = source;
			throw new Error(`unknown capture source: ${String(unhandled)}`);
		}
	}
}

/**
 * What re-reading the capture directory would do for the rows on screen — the
 * one sentence in the Decay card's reserved listing slot.
 *
 * A `never` arm and no default, like `refusalText`, and for the reason stated
 * at the top of this file: a control that is disabled with no reason cannot be
 * told from a control that is broken. Rescan was `disabled={source() !==
 * "board"}` and said nothing, so on the Tool source it read as a bug — Gabe,
 * 2026-08-23, having just emptied `0:/sys/accelerometer` and wanting the list
 * in front of him to admit it.
 *
 * Always a sentence, including when the button IS enabled, so the slot is the
 * same box in every state and its arrival moves nothing.
 */
export function rescanNoteText(r: Rescan): string {
	switch (r.kind) {
		case "lists-the-rows":
			return `These rows are this card's listing of ${ACCEL_DIR}. Rescan reads the directory again.`;
		case "checks-the-rows":
			// Two sentences for one control, because the answer to "what would
			// pressing this tell me" changes once it has been pressed. Before:
			// nothing on screen is a claim about the SD card. After: the marks on
			// the rows are, and they are what the operator is being pointed at.
			return r.checked
				? `Checked against ${ACCEL_DIR}: a row marked missing has no file left to redraw, only the numbers already recorded. Rescan checks again.`
				: `T${r.tool}'s captures are named by ${RESULTS_PATH(r.tool)}. Rescan reads ${ACCEL_DIR} to see which of them are still on the card.`;
		case "nothing-to-list":
			// The only source Rescan cannot serve, and the sentence says what to
			// do instead rather than merely refusing.
			return `These CSVs came off this computer, not the card, so ${ACCEL_DIR} holds nothing to re-read for them. Import a file again to refresh it.`;
		default: {
			const unhandled: never = r;
			throw new Error(`unknown rescan: ${String(unhandled)}`);
		}
	}
}

/**
 * What the captures table's When column reads.
 *
 * ONE function over the date AND the liveness, because a file that is not
 * there has no date and the two answers belong to one cell. A `gone` row's
 * date was an em dash before — the same em dash a live tool row shows — which
 * is precisely how a dead reference passed for a healthy one.
 *
 * `held`, `unchecked` and `live` all read the row's own date, and that is not
 * three arms doing one thing by accident: an import has no board date, an
 * unchecked row has no claim to make, and a live one has its listing's date.
 * None of them is missing, so none of them says so.
 */
export function captureWhenText(when: string, live: Liveness): string {
	switch (live.kind) {
		case "held":
		case "live":
			return when;
		case "unchecked":
			// A tool row before anyone has listed the directory. It reads
			// "unchecked" rather than the em dash a live row shows, because the em
			// dash is what a healthy row looks like and this card has made no
			// claim at all about this one. Board rows never reach here: the rows
			// ARE the listing, so their liveness is settled by their existence.
			return "unchecked";
		case "gone":
			return "missing";
		default: {
			const unhandled: never = live;
			throw new Error(`unknown liveness: ${String(unhandled)}`);
		}
	}
}

/**
 * What a reference's liveness means, in full, for the places with room to say
 * it: the row's own tooltip and the verdict beside the chart when the operator
 * picks a capture that cannot be drawn.
 *
 * Empty for the two states that are not news. A row whose bytes are in hand
 * and a row whose file is on the card have nothing to add to their own name,
 * and a slot that filled with a sentence saying so would be noise on 259 rows.
 */
export function livenessNote(live: Liveness, file: string): string {
	switch (live.kind) {
		case "held":
		case "live":
			return "";
		case "unchecked":
			return `${file} has not been checked against ${ACCEL_DIR} — press Rescan to see whether it is still on the card.`;
		case "gone":
			// Says what SURVIVES as well as what is lost. The fit beside this row
			// is a real measurement of a real move and stays on screen; it is the
			// redraw, and only the redraw, that the deletion took away.
			return `${file} is no longer in ${ACCEL_DIR}. Its recorded numbers are all that is left of it — there is nothing to draw.`;
		default: {
			const unhandled: never = live;
			throw new Error(`unknown liveness: ${String(unhandled)}`);
		}
	}
}

/* ------------------------------------------------- what the machine is doing */

/** What a run is called, in the operator's words rather than the union's. */
export function runKindText(kind: RunKind): string {
	switch (kind) {
		case "verify":
			// Named for what it PROVES, not for what it does. The motion is
			// the same ring a baseline uses; what makes it a verify is the
			// shaper installed in front of it.
			return "Verify";
		case "measure":
			return "Measure";
		case "sweep":
			return "Sweep";
		default: {
			const unhandled: never = kind;
			throw new Error(`unknown run kind: ${String(unhandled)}`);
		}
	}
}

/** "8 of 12 captures", singular where it has to be. */
const captureTally = (captured: number, expected: number): string =>
	`${captured} of ${expected} ${expected === 1 ? "capture" : "captures"}`;

/**
 * What a finished run left the shaper as, in one clause.
 *
 * The clause is not decoration and is not conditional on the run having gone
 * well: `Procedure.run` sends the restore from a `finally`, so it happens on a
 * cancel and on a failure too, and what the board was LEFT with is a fact about
 * the machine the operator prints with next. A "done" that did not mention it
 * is a report that hides the one thing the operator cannot see for themselves.
 *
 * Three sentences for three machines, with a `never` arm (#258). The middle
 * one is a Measure or a Sweep doing what it is for, so it is said in ordinary
 * type: the capitals stay reserved for a restore that did not happen (ABORT,
 * RESET, a dropped run — Gabe, 2026-12-09: "keep the warning"). It says what
 * the run DID, not what the board now has: a tool given back runs its own
 * macro, which may set a shaper, and the status card's warning reads the board.
 */
function restoreClause(shaper: ShaperLeft): string {
	switch (shaper) {
		case "put-back":
			return " The machine's shaper is back as it was found.";
		case "left-off":
			return " The run put no shaper back — apply one before printing.";
		case "not-put-back":
			return " THE SHAPER WAS NOT PUT BACK — check M593 before printing.";
		default: {
			const unhandled: never = shaper;
			throw new Error(`unknown shaper state: ${String(unhandled)}`);
		}
	}
}

function abortedLead(by: StoppedBy): string {
	switch (by) {
		case "abort":
			return "Aborted";
		case "reset":
			return "Dropped by RESET";
		default: {
			const unhandled: never = by;
			throw new Error(`unknown stop: ${String(unhandled)}`);
		}
	}
}

function outcomeText(outcome: MotionOutcome, captured: number, expected: number): string {
	switch (outcome.kind) {
		case "done":
			return `Ran ${captureTally(captured, expected)}.`;
		case "cancelled":
			return `Cancelled after ${captureTally(captured, expected)}.`;
		case "aborted":
			// A stopped run's restore goes nowhere (control/machineAbort.ts),
			// and a restore is two things: the tool and (a verify's) the shaper. The tool is
			// said here; the shaper is `restoreClause`'s sentence, which follows
			// this one whenever the run had touched the machine. The two
			// openings differ because the two buttons do: ABORT sent the machine
			// a stop, and RESET sent it nothing at all.
			return `${abortedLead(outcome.by)} after ${captureTally(captured, expected)} — nothing more was sent, so the tool was not put back.`;
		case "refused":
			// The planner's own words, unchanged: one refusal, one sentence,
			// wherever it is shown.
			return `Refused — ${refusalText(outcome.refusal)}.`;
		case "failed":
			// The reason comes from the run itself — including the two the capture
			// wait tells apart: a board that finished a capture and could not write
			// the file, and a board that never captured at all. Those are different
			// jobs for the operator, so the sentence is passed through whole rather
			// than summarised into "failed".
			return `Stopped after ${captureTally(captured, expected)}: ${outcome.why}`;
		default: {
			const unhandled: never = outcome;
			throw new Error(`unknown motion outcome: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * The one sentence under the Capture card's progress bar.
 *
 * A `never` arm and no default, exactly like `refusalText`: a state added to
 * `MotionState` stops compilation here until somebody has written its sentence,
 * because a status line that silently renders "" is indistinguishable from a
 * card that is broken.
 *
 * The idle sentence is where the CONSENT is stated. This is the first control
 * in this UI that drives the carriage for its own reasons rather than because
 * somebody pressed a jog button, and the operator is about to hand it a series
 * of full-speed passes with nobody watching the axis — so the resting state of
 * this line says what will happen and what will not, rather than saying nothing.
 */
export function motionStateText(state: MotionState): string {
	switch (state.kind) {
		case "idle":
			return "Nothing is running. Arming shows the exact moves; the machine is read again the moment you confirm, and any step whose carriage is not where the plan expects ends the run rather than being corrected.";
		case "planning":
			return `${runKindText(state.run)}: reading the machine…`;
		case "running":
			return `${runKindText(state.run)} step ${state.step} of ${state.steps}: ${state.label} · ${captureTally(state.captured, state.expected)} recorded`;
		case "restoring":
			// Not "putting the shaper back": only a verify does that now (#258),
			// and this state is every run's.
			return `Finishing the run — ${captureTally(state.captured, state.expected)} recorded.`;
		case "fitting":
			return `Fitting ${state.done + 1} of ${state.total} — one ring-down per capture.`;
		case "ended":
			// The restore clause appears only when something was actually sent. A
			// refusal reaches the machine with nothing, and a report discussing
			// the machine's shaper after one would describe a run that never
			// happened.
			return `${runKindText(state.run)}: ${outcomeText(state.outcome, state.captured, state.expected)}${state.touched ? restoreClause(state.shaper) : ""}`;
		default: {
			const unhandled: never = state;
			throw new Error(`unknown motion state: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * What an armed confirm is about to do, stated with the numbers the PLAN
 * carries.
 *
 * Every figure comes from the plans themselves — the capture count from
 * `plannedCaptureCount`, the move from the settings that built them — so the
 * sentence an operator consents against cannot describe a different run from
 * the one that would be sent. Escape is named because `createArmed` guarantees
 * it, and a two-step control whose way out is invisible is a two-step control
 * with no way out.
 */
export function armedRunText(req: RunRequest, captures: number, distMm: number, speedMmS: number, first: string, last: string): string {
	const what = `${captures} ${captures === 1 ? "capture" : "captures"}, ${distMm} mm at ${speedMmS} mm/s, writing ${first} … ${last} to ${ACCEL_DIR}`;
	// A verify NAMES THE SHAPER, because that is the whole content of the run
	// and the confirm is where consent is given. Everything else about it is
	// identical to a baseline — same distance, same speed, same repeats — so a
	// sentence without the shaper describes a run the operator cannot tell
	// apart from the one they already did.
	// And each says what it leaves the shaper as, because that is a change to
	// the machine the operator is consenting to: a verify puts it back, a
	// Measure and a Sweep leave shaping off (#258).
	return req.kind === "verify"
		? `Confirm verify: install ${cmd.inputShaping(req.spec)} and re-measure — ${what}. The shaper is put back afterwards. Escape cancels.`
		: `Confirm ${runKindText(req.kind).toLowerCase()}: ${what}. Shaping is left off afterwards. Escape cancels.`;
}

/**
 * What the save bar is about to write, which is not the same for both runs.
 *
 * A baseline save REPLACES the tool's fingerprint. A verify save ADDS a
 * measured comparison and leaves the fingerprint alone. Calling both "write
 * T0's fingerprint" told the operator the second would do the first.
 */
export function armedSaveText(purpose: BatchPurpose, tool: number, path: string): string {
	return purpose.kind === "verify"
		? `Confirm: record how ${cmd.inputShaping(purpose.spec)} measured against T${tool}'s baseline, in ${path}. The baseline is not changed. Escape cancels.`
		: `Confirm: write T${tool}'s fingerprint to ${path}. Escape cancels.`;
}

/* ------------------------------------------- what the readings actually mean */

/** One decimal, the resolution the fitter and the 1 Hz sweep bins can justify. */
const hzText = (v: number): string => v.toFixed(1);

/**
 * Two decimals, for a SPREAD rather than a frequency.
 *
 * A spread is a small difference and one decimal destroys it in the direction
 * that matters: 0.23 Hz becomes "0.2", and a 0.04 Hz spread becomes "0.0",
 * which reads as exactly zero. The whole finding is the contrast between one
 * end that moves and one that does not, so the end that does not has to be
 * legible as small-but-measured rather than as nothing.
 */
const spreadText = (v: number): string => v.toFixed(2);

/**
 * One sentence per caveat, in the operator's vocabulary, citing the numbers it
 * was derived from.
 *
 * Here rather than in a module of its own for the reason the file header
 * already gives: ONE table, so the sweep card's inline note and the status
 * card's thread cannot say different things about the same measurement.
 *
 * Every sentence states the FACT and, where there is one, the remedy. Where
 * there is no remedy the sentence says what the number is good for instead,
 * because "we cannot tell you, and here is what would" is a legitimate finding
 * and often the most useful one.
 */
export function caveatText(c: Caveat): string {
	switch (c.kind) {
		case "forcing-band-excludes-mode":
			// Both ends of the band AND the speed that would fix it. The band
			// alone reads as a complaint; the speed makes it an instruction.
			return `nothing in this sweep drove ${c.axis} at ${hzText(c.modeHz)} Hz — the ladder forces ${hzText(c.bandHz[0])}–${hzText(c.bandHz[1])} Hz, so this band is black whether or not the mode is real; a pass near ${c.needMmPerS.toFixed(1)} mm/s would bracket it`;
		case "locus-above-nyquist":
			return `the ${c.speeds.length} fastest ${c.speeds.length === 1 ? "pass" : "passes"} (${c.speeds.join(", ")} mm/s) force up to ${hzText(c.forcedHz)} Hz, above the ${hzText(c.nyquistHz)} Hz this accelerometer can sample — those rows cannot show their own forced ridge, so the black there is the instrument, not the machine`;
		case "rows-not-analysed":
			return `${c.rows - c.analysed} of ${c.rows} speeds held too little constant-velocity motion to transform — those rows are missing, not quiet`;
		case "mode-on-forcing-locus":
			return `${c.axis} at ${hzText(c.modeHz)} Hz is exactly what the motors force at ${c.speedMmPerS.toFixed(0)} mm/s, so this is likely torque ripple rather than a resonance — shaping cannot move it; current, microstepping and the mechanics can`;
		case "mode-locus-unknown":
			// Silence here would read as "checked, and fine".
			return "no sweep on this tool, so whether these modes are resonances or motor ripple has not been checked — build one to find out";
		case "direction-spread":
			return `${c.axis} reads differently at the two ends of the move: ${spreadText(c.plusHz)} Hz of spread in the plus direction against ${spreadText(c.minusHz)} Hz in the minus, on a ${hzText(c.modeHz)} Hz mode — one end alone consumes the ±10 % the ranking is scored over`;
		case "fits-refused":
			return `${c.refused} of ${c.of} ${c.axis} captures were refused — ${refusalReasonText(c)}`;
		case "one-direction-only":
			// Names the direction that WORKED, not the one that failed: the
			// operator's question is "what have I actually measured?".
			return `${c.axis} rests entirely on ${c.dir === "+" ? "plus" : "minus"}-direction moves — the other ${c.refused} were refused, and the ring-down happens at the opposite end of the axis each way, so this describes one end of the travel`;
		case "axes-agree":
			// Names BOTH readings, because the tool genuinely cannot tell them
			// apart yet and picking one would be the invented verdict this layer
			// exists to prevent. The remedy is the measurement that would settle
			// it, not a guess.
			return `X and Y came back ${(c.apartFraction * 100).toFixed(1)} % apart (${c.xHz.toFixed(1)} and ${c.yHz.toFixed(1)} Hz) — two axes of one machine normally ring at clearly different frequencies, so this is either a shared frame mode or a shaper that was active and suppressed both; nothing recorded here says which`;
		case "few-fits":
			return `${c.axis} rests on ${c.n} of ${c.of} captures — a median over that few moves with any one of them`;
		case "ranking-trade-off":
			// Percentages, because "0.0081" is a number and "0.8 % of the ring
			// left" is a fact about the machine. Milliseconds stay milliseconds:
			// that is what the operator feels as rounded corners.
			return `this list is ordered by ringing left, not by what it costs — ${c.bestType.toUpperCase()} leaves ${(c.bestResidual * 100).toFixed(1)} % and adds ${c.bestMs.toFixed(0)} ms of smoothing to every direction change, while ${c.leanType.toUpperCase()} leaves ${(c.leanResidual * 100).toFixed(1)} % for ${c.leanMs.toFixed(0)} ms; nothing here weighs one against the other`;
		case "verify-artefact":
			return `${c.spec} excites ${hzText(c.hz)} Hz on ${c.axis} at ${c.peakG.toFixed(3)} g, which the unshaped machine does not — the shaper is the source, so no tuning of it will help; try another candidate`;
		case "verify-unjudged":
			// Says why it could not be checked AND what would let it be, rather
			// than reporting a clean result nobody established.
			return `${c.spec} could not be checked for new peaks on ${c.axes.join(" and ")}: the baseline has no mode there to compare against, so a ring on that axis cannot be told from one the machine always had — measure again until ${c.axes.length === 1 ? "that axis fits" : "those axes fit"}`;
		case "predicted-not-measured":
			return `these ${c.n} are arithmetic over the fingerprint, not measurements — verify one on the machine before trusting the order`;
		case "inherited":
			return `from the ${c.from} these were ranked from: ${caveatText(c.caveat)}`;
		default: {
			const unhandled: never = c;
			throw new Error(`unknown caveat: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/* -------------------------------------------------- installing a shaper */

/**
 * The difference between the two acts, in the words that matter to somebody
 * about to press the button.
 *
 * Stated as WHAT SURVIVES rather than as "temporary/permanent", because the
 * thing an operator actually needs to predict is whether the machine is still
 * shaped tomorrow — and on a toolchanger the answer turns on `tpost<N>.g`
 * running at every pickup, which "temporary" does not convey.
 */
export function applyHowText(how: ApplyHow): string {
	switch (how) {
		case "send":
			return "on the machine now, until it is reset or the next toolchange runs tpost over it";
		case "macro":
			return "written into the tool's post-select macro, so every pickup of this head applies it";
		default: {
			const unhandled: never = how;
			throw new Error(`unknown apply kind: ${String(unhandled)}`);
		}
	}
}

/** The armed confirm: the exact line, where it is going, and what that means. */
export function armedApplyText(i: ApplyIntent): string {
	const line = cmd.inputShaping(i.spec);
	return i.how === "send"
		? `Confirm: send ${line} to the machine — ${applyHowText("send")}. Escape cancels.`
		: `Confirm: write ${line} into ${toolMacroPath(i.tool)} for T${i.tool} — ${applyHowText("macro")}. Escape cancels.`;
}

export function applyStateText(s: ApplyState): string {
	switch (s.kind) {
		case "idle":
			return "";
		case "working":
			return s.how === "send" ? "sending…" : "writing the macro…";
		case "done":
			// Names the LINE and the consequence, not just success: "applied" is
			// not an answer to "will this survive the next toolchange".
			return `${s.line} — ${applyHowText(s.how)}`;
		case "failed":
			return s.why;
		default: {
			const unhandled: never = s;
			throw new Error(`unknown apply state: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * The status card's one message line, picked from two independent sources
 * that never both matter equally: a results file this build could not parse
 * outranks a failed rank or run, because the unreadable file makes everything
 * else the card shows suspect. Empty when neither has anything to say, which
 * is the ordinary case and the one #98 stopped reserving a row for.
 *
 * What ABORT did is NOT one of the sources (#272). This line is mounted only
 * when it has something to say, so a sentence routed through it adds a line to
 * the card; ABORT's sentence has a slot of its own that is always there
 * (`.shp-said`, cards/ShapingCards.tsx), and it is never behind an older
 * sentence because it does not share a line with one.
 */
export function statusMessageText(storeError: string, problem: string): string {
	return storeError || problem;
}

// `abortStateText` lives with `AbortState` (control/machineAbort.ts): the
// screen's EAGER header says the same sentence when the Lab's chunk has not
// loaded, and it may not import this module.
export { abortStateText } from "../control/machineAbort.ts";

/**
 * One shaper as the status card says it: `ZVDDD · F17.5 · S0.100`.
 *
 * A frequency or a damping that is null is left out, separator and all. No
 * default stands in for it: the tpost line may not give one, and a number the
 * file does not hold is not this card's to state.
 *
 * @invariant running-and-saved-say-a-shaper-in-one-form
 * @rung 6  choke-point — `runningText` and `savedText` both build their shaper
 *          arm with this function and with nothing else, so the separator and
 *          the two precisions exist once. It is not exported: no other module
 *          can format a shaper for those two lines.
 *          test/shaping-applied-configured.test.ts compares the two lines for
 *          the same shaper, and has a red check for one that differs
 * @why RUNNING and SAVED sit one above the other so the operator can compare
 *      the board's shaper with the tpost file's (#288; Gabe, 2026-12-10: "yes,
 *      add S to SAVED"). SAVED said `ZVDDD F17.5` under RUNNING's
 *      `ZVDDD · F17.5 · S0.100`: one shaper read as two, and a damping that
 *      differed did not show at all
 * @debt a third caller in this file could still write the form by hand.
 *       Promote: a branded string type that only this function makes, taken by
 *       the card's two value elements
 */
function shaperText(type: string, F: number | null, S: number | null): string {
	const parts = [type.toUpperCase()];
	if (F !== null) parts.push(`F${F.toFixed(1)}`);
	if (S !== null) parts.push(`S${S.toFixed(3)}`);
	return parts.join(" · ");
}

/**
 * The status card's RUNNING line: the shaper the board runs for this tool now.
 *
 * Takes the reading `appliedTo` made (shaping/shapingOff.ts) and nothing else.
 * The dash is the board not having reported; "none" is a board that has.
 */
export function runningText(running: Applied, tool: number): string {
	switch (running.kind) {
		case "unreported":
			return "—";
		case "none":
			return "none";
		case "not-current":
			return `none — T${tool} is not the current tool`;
		case "shaper":
			return shaperText(running.board.type, running.board.frequency, running.board.damping);
		default: {
			const unhandled: never = running;
			throw new Error(`unknown running reading: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/**
 * The status card's SAVED line: what the tool's `tpost<N>.g` holds.
 *
 * A shaper is said in RUNNING's form (`shaperText`), so the two lines compare
 * at a glance. The file's own M593 line is the hover on it.
 */
export function savedText(saved: Configured): string {
	switch (saved.kind) {
		case "pending":
			return "reading tpost…";
		case "none":
			return "none";
		case "unknown":
			return "tpost unknown";
		case "shaper":
			return shaperText(saved.type, saved.F, saved.S);
		default: {
			const unhandled: never = saved;
			throw new Error(`unknown saved reading: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/** How the SAVED line is coloured: the card's normal text, or its fault red. */
export type SavedTone = "normal" | "fault";

/**
 * The colour of the status card's SAVED line.
 *
 * Owner ruling (Gabe, 2026-12-10: "just make "no shaper configured" red and
 * the other values the normal color"). A tpost file with no shaper in it is
 * the fault. A file that could not be read, or is still being read, is not
 * known to hold no shaper, so it is not red.
 *
 * @invariant every-saved-reading-has-a-tone
 * @rung 7  totality — `savedTone` switches on the `Configured` discriminant
 *          with a `never` arm and no default, so a reading added to
 *          `Configured` (shaping/toolMacro.ts) stops compilation here until
 *          its colour is decided. The tone is decided from the reading's kind,
 *          not from the words `savedText` gives it, so a change of words
 *          cannot change the colour
 * @why red on this line tells the operator the tool's tpost file sets no
 *      shaper. A new reading that fell through to red, or to normal, by
 *      default would say that, or fail to, with nobody having decided it
 * @limit this covers the decision only. That the card puts the tone on ONE
 *        element as a class, and that the class changes colour alone, are
 *        source assertions in test/shaping-applied-configured.test.ts (rung 3)
 */
export function savedTone(saved: Configured): SavedTone {
	switch (saved.kind) {
		case "none":
			return "fault";
		case "pending":
		case "unknown":
		case "shaper":
			return "normal";
		default: {
			const unhandled: never = saved;
			throw new Error(`unknown saved reading: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/** The five value cells of one row of the status card's tools table. */
export type ToolRowText = { readonly shaper: string; readonly f: string; readonly s: string; readonly x: string; readonly y: string };

/** One measured axis in a cell: frequency in Hz, then damping. */
const axisText = (axis: MeasuredAxis | null): string => (axis === null ? "" : `${axis.f.toFixed(1)} / ${axis.zeta.toFixed(3)}`);

/**
 * The words of one tools-table row (shaping/toolMacro.ts `toolRowOf`).
 *
 * A row that is not a shaper says, in its Shaper cell, exactly what the SAVED
 * line says of the same file (`savedText`), and its other cells are empty. A
 * value the file does not give is an empty cell, never a dash or a zero.
 */
export function toolRowText(row: ToolRow): ToolRowText {
	if (row.kind !== "shaper") return { shaper: savedText(row), f: "", s: "", x: "", y: "" };
	return {
		shaper: row.type.toUpperCase(),
		f: row.F === null ? "" : row.F.toFixed(1),
		s: row.S === null ? "" : row.S.toFixed(3),
		x: axisText(row.X),
		y: axisText(row.Y),
	};
}

/** The colour of a row's Shaper cell: `savedTone`'s answer for the same kind,
 *  so the table and the SAVED line colour one file one way. */
export function toolRowTone(row: ToolRow): SavedTone {
	return savedTone(row.kind === "shaper" ? { kind: "shaper", type: row.type, F: row.F, S: row.S } : row);
}

/** The hover on a row's measured cells: what the comment line states, in
 *  words, or "" when it states nothing. */
export function toolRowMeasuredText(row: ToolRow): string {
	if (row.kind !== "shaper" || (row.X === null && row.Y === null)) return "";
	const parts: string[] = [];
	for (const axis of ["X", "Y"] as const) {
		const mode = row[axis];
		if (mode !== null) parts.push(`${axis} ${mode.f.toFixed(1)} Hz, damping ${mode.zeta.toFixed(3)}`);
	}
	return `${parts.join("; ")}${row.measured === null ? "" : `; measured ${row.measured}`}`;
}
