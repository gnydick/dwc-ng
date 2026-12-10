/**
 * The Shaping screen's eight card bodies.
 *
 * They are all views over ONE service (compose/services.ts `shaping`): the
 * per-tool results store, which tool the screen is looking at, and which
 * capture/candidate row is selected. Nothing here holds state of its own that
 * another card also wants, so two cards cannot disagree about which tool is
 * being tuned — the failure a per-card signal would guarantee on a screen
 * whose whole point is following one measurement from capture to apply.
 *
 * WHICH TOOL, specifically, is set from exactly one place: the picker in
 * `ShapingStatusBody`. GIT_90 added the picker; fix round 1 (Gabe, 2026-08-26,
 * "one picker for the entire screen so everything implicitly uses the chosen
 * tool") removed the two other places that had grown their own route to the
 * same signal — the Sweep card's own chip row, and the Decay card's
 * independent attribution `<select>` — so `grep -rn "svc.setTool("` over this
 * file returns exactly one call site. A future card that adds a second one is
 * the regression this note exists to make easy to catch.
 *
 * Everything the cards SHOW is derived, never stored twice: a fingerprint is
 * whatever the store parsed, a candidate's numbers are re-scored by the engine
 * against that fingerprint (shaping/results.ts), and every M593 string comes
 * out of `cmd.inputShaping`. No G-code is assembled here.
 *
 * Machine access: none in this file yet. The run controls (task D3) and the
 * macro write (task G2) arrive with their own `createArmed` two-step; a
 * procedure's commands are unreachable from a card by construction
 * (shaping/procedure.ts keeps them in `#`-private fields), so the only route
 * to the machine a card will ever have is a `cmd.*` builder it names itself.
 *
 * THE WALK (`.shp-walk`, the "Means" block that used to sit above the
 * Running line) is GONE, deliberately, not lost to an accident. GIT_90
 * round 5, Gabe, driving the code-complete build: "there's a big section
 * above the picker that we don't need in the shaping card." It carried a
 * real rationale — built stages-first (evidence/walk.ts) so a freshly
 * wiped tool still walked five open questions instead of going silent, per
 * GitHub #68 and Gabe's own 2026-08-24 report of exactly that silence —
 * and the owner overrode that rationale on sight, in the running app, not
 * by forgetting it existed. `walkThrough`, `evidence/walk.ts`,
 * `evidence/inquiry.ts` and `copy.ts`'s `inquiryText`/`answerText` were
 * deleted with it (zero remaining callers, checked) rather than left as an
 * unused path. A future reader who finds this paragraph via `git blame` or
 * `git log -S walkThrough` is looking at a removal, not a regression:
 * restoring it would reinstate what the owner rejected.
 *
 * Positional stability is the governing constraint: this screen updates while
 * a measurement runs, so every table declares fixed column tracks, every
 * numeric cell is tabular, and a value that can be absent renders an em dash
 * rather than collapsing its row.
 */
import { For, type JSX, Match, Show, Switch, children, createEffect, createMemo, createSignal, onMount } from "solid-js";
import { cmd } from "../control/commands.ts";
import { copyText } from "../shell/copyText.ts";
import { createArmed } from "../control/armed.ts";
import { abortStateText, armedRunText, armedSaveText, batchSummaryText, type CaptureSource, captureSourceLabel, captureWhenText, livenessNote, motionStateText, refusalText, rescanNoteText, runKindText, shapingOffText, statusMessageText, stepStatusText, sweepStateText } from "../shaping/copy.ts";
import { appliedText, configuredText, toolProgressText } from "../shaping/copy.ts";
import type { CardCtx } from "../compose/ctx.ts";
/**
 * The Lab's service, re-exported so it travels in THIS chunk.
 *
 * A VALUE re-export and not a type one, deliberately, and it is doing two jobs.
 * It puts `compose/shapingService.ts` in the same chunk as these eight bodies,
 * so opening the screen is one request rather than two on a server CLAUDE.md's
 * first constraint is about; and it is what `compose/cards.tsx`'s
 * `loadShapingLab` hands to `provideShapingService`, so deleting this line does
 * not quietly stop the registration — it fails to compile.
 */
export { shapingService } from "../compose/shapingService.ts";
/**
 * The Lab's rules, in THIS chunk too, for the same reason (#276).
 *
 * `?inline` makes the sheet a string in this module instead of a file beside
 * it, so opening the screen is still one request. It is installed here, at
 * module scope: this module is evaluated once, before any body in it can
 * render, so no Lab card is ever drawn without its rules.
 */
import labSheet from "./ShapingCards.css?inline";
import { installStyleSheet } from "../util/styleSheet.ts";
installStyleSheet("shaping-lab", labSheet);
import { nextStep, SHAPING_STEPS, type StepInputs, type StepSpec } from "../shaping/steps.ts";
import { productsFor } from "../shaping/evidence/products.ts";
import { reportText } from "../shaping/accelReport.ts";
import type { ApplyHow, ApplyIntent } from "../shaping/applyRun.ts";
import { applyStateText, armedApplyText } from "../shaping/copy.ts";
import type { Evidence } from "../shaping/evidence/evidence.ts";
import type { Caveat } from "../shaping/evidence/caveat.ts";
import { caveatText } from "../shaping/copy.ts";
import { configuredOf, type MacroRead, toolMacroPath } from "../shaping/toolMacro.ts";
import type { Envelope, ShapingConfig, ShapingDefaults } from "../config/types.ts";
import type { Shaping } from "../om/types.ts";
import type { Artefact } from "../shaping/engine/artefact.ts";
import { isMode, MIN_CYCLES, type Axis, type Fingerprint, type Mode, type NoFit } from "../shaping/engine/fit.ts";
import { type Candidate, customCandidate } from "../shaping/engine/rank.ts";
import { convolve, type Impulses, type ShaperSpec, zv } from "../shaping/engine/shapers.ts";
import { seconds } from "../shaping/engine/units.ts";
import { longestCapture, plannedSegments, type CaptureWindow, type Plan, type PlannedSegment } from "../shaping/procedure.ts";
import { captureNameRange, defaultPrefix, envelopeText, plannedCaptureCount, RUN_KINDS, runOrigin, runPlans, safePrefix, type RunKind, type RunRequest } from "../shaping/runPlan.ts";
import { commitMotionField, MOTION_FIELDS } from "../shaping/motionFields.ts";
import { motionBad, motionBusy, motionProgress } from "../shaping/motionRun.ts";
import { type Applied, appliedTo, shapingIsOff } from "../shaping/shapingOff.ts";
import { fitCapturesOf, runMotion } from "../shaping/runner.ts";
import { planarPosition, travelAcceleration } from "../shaping/preconditions.ts";
import { MAP_STAGE_STYLE, mapPoint, mapSummary, mapView, type MapView } from "../charts/mapData.ts";
import { capturesOf, fingerprintOf, RESULTS_PATH, type ToolResults } from "../shaping/results.ts";
import type { VerifiedCandidate } from "../shaping/store.ts";
import type { Selection } from "../shaping/selection.ts";
import { DecayChart } from "../charts/DecayChart.tsx";
import { SweepHeatmap } from "../charts/SweepHeatmap.tsx";
import { fingerprintMarkers, type SweepMarker } from "../charts/sweepData.ts";
import type { SweepMatrix } from "../shaping/engine/sweep.ts";
import type { FullStep } from "../shaping/fullStep.ts";
import { decaySeries, type DecayView } from "../charts/decayData.ts";
import { ACCEL_DIR, accelPath, boardRef, type CaptureFamily, type CaptureRef, captureNameParts, chosenCaptures, familyView, type Liveness, matchesQuery, MAX_BATCH, rescanReadiness, resolvePick, type SweepFamily } from "../shaping/captures.ts";
import { useEngine } from "../shaping/useEngine.ts";
import type { FitResult } from "../shaping/worker.ts";

/** The one em dash this screen uses for "no value", so every reserved slot
 *  fills with the same glyph and none of them is a different width. */
const NONE = "—";

const hz1 = (v: number): string => `${v.toFixed(1)} Hz`;
const zeta3 = (v: number): string => `ζ ${v.toFixed(3)}`;
const g3 = (v: number): string => `${v.toFixed(3)} g`;
const ms0 = (s: number): string => `${Math.round(s * 1000)} ms`;
const pct0 = (fraction: number): string => `${Math.round(fraction * 100)}%`;

/** A residual that an axis never produced (it did not ring) has no percentage. */
const pctOrNone = (fraction: number | undefined): string => (fraction === undefined ? NONE : pct0(fraction));

/**
 * The reasons `fitDecay` declines, in the operator's words. Total over the
 * whole `Mode | NoFit` union so the caller never has to narrow twice — a Mode
 * simply has no reason to give, and the branch that shows this one is the one
 * that already established there is no Mode.
 */
function fitReasonText(fit: Mode | NoFit): string {
	if (isMode(fit)) return NONE;
	switch (fit.reason) {
		case "short-window":
			return "window too short";
		case "below-floor":
			return "no ringing";
		case "short-decay":
			// The verdict box says how nearly it made it; this cell has room
			// only for the rule it missed, and quotes the fitter's own count.
			return `under ${MIN_CYCLES} cycles`;
		case "damping-out-of-range":
			return "damping out of range";
	}
}

/** The M593 line a spec becomes — the same builder the machine would be sent. */
const shaperLine = (spec: ShaperSpec): string => cmd.inputShaping(spec);

/** A spec in table-column form: what it is, and its two parameters. */
const specName = (spec: ShaperSpec): string => (spec.type === "custom" ? "custom" : spec.type.toUpperCase());
const specF = (spec: ShaperSpec): string => (spec.type === "custom" ? NONE : `${spec.F.toFixed(1)}`);
const specS = (spec: ShaperSpec): string => (spec.type === "custom" ? NONE : `${spec.S.toFixed(3)}`);

/**
 * What limits this card's own reading, in one reserved slot.
 *
 * ONE CALL SITE TODAY — the Sweep card, below. This doc used to say "one
 * component for all three cards", which was never true of the code: #136
 * counted the call sites and found exactly one, so the sentence was describing
 * an intention rather than the tree. Corrected rather than deleted, because the
 * reason for the shape still holds and is the reason to keep it a component:
 * three copies of this JSX would be three cards that come to describe the same
 * measurement differently, and the second copy is the tripwire that says the
 * design was already wrong. A second consumer therefore extends THIS, and any
 * guard on the slot belongs here rather than on a card.
 *
 * The slot is present in every state and holds the em dash when there is
 * nothing to say, so a finding arriving never moves the rows under it — which
 * is exactly what `.shp-caveat`'s missing `flex: 0 0 auto` was silently undoing
 * (#136: the box rendered at 0px, so the reserved slot reserved nothing and the
 * caveat text was invisible on every browser). Only the FIRST caveat is shown:
 * the full list is the status card's job, and a card that grew by a line per
 * finding would be a card whose height depends on how bad the news is.
 */
function CardCaveat(props: { evidence: Evidence<unknown> }) {
	const first = createMemo((): Caveat | null => {
		const e = props.evidence;
		return e.state === "held" && e.caveats.length > 0 ? e.caveats[0]! : null;
	});
	return (
		<p class="shp-caveat">
			<Show when={first()} fallback={NONE}>
				{c => <span title={caveatText(c())}>{caveatText(c())}</span>}
			</Show>
		</p>
	);
}

/** One axis of a fingerprint as a single cell: frequency over damping and
 *  peak. Two lines either way — an axis that did not fit reserves the second
 *  line rather than shortening its row below its neighbours'. */
function ModeCell(props: { mode: Mode | null }) {
	return (
		<Show
			when={props.mode}
			fallback={<><span class="shp-mode-f shp-nil">{NONE}</span><span class="shp-sub">not measured</span></>}
		>
			{mode => (
				<>
					<span class="shp-mode-f">{hz1(mode().f)}</span>
					<span class="shp-sub">{zeta3(mode().zeta)} · {g3(mode().peakG)}</span>
				</>
			)}
		</Show>
	);
}

/** The artefacts of a verified candidate, as the con they are. */
function Artefacts(props: { artefacts: readonly Artefact[]; unjudged: readonly ("X" | "Y")[] }) {
	return (
		<>
			<For each={props.artefacts}>
				{a => (
					<li class="shp-note shp-con">
						excites {a.hz.toFixed(0)} Hz on {a.axis} ({g3(a.peakG)}) that the unshaped machine does not
					</li>
				)}
			</For>
			{/* An axis with no baseline mode was NOT checked, and saying "no new
			    peaks" there would claim a result nobody established. This is the
			    same mistake `measured` already refuses to make by leaving an
			    unmeasured axis out rather than reporting it as zero. */}
			<Show when={props.unjudged.length > 0}>
				<li class="shp-note shp-con">
					not checked on {props.unjudged.join(" and ")} — the baseline has no mode there to compare against
				</li>
			</Show>
			<Show when={props.artefacts.length === 0 && props.unjudged.length === 0}>
				<li class="shp-note shp-pro">no new peaks — the machine gained nothing it did not have</li>
			</Show>
		</>
	);
}

/* ------------------------------------------------------------------ 1. status */

/** What a tool's tpost macro said, as one always-present line. Every arm is a
 *  sentence: the row's height must not depend on which one it is in. */
function MacroLine(props: { tool: number; read: MacroRead }) {
	return (
		<Switch fallback={<span class="shp-nil">reading {toolMacroPath(props.tool)}…</span>}>
			<Match when={props.read.kind === "line" ? props.read : null}>
				{found => <span class="shp-mono">{found().line}</span>}
			</Match>
			<Match when={props.read.kind === "no-line"}>
				<span class="shp-nil">no M593 line in {toolMacroPath(props.tool)}</span>
			</Match>
			<Match when={props.read.kind === "absent"}>
				<span class="shp-nil">no {toolMacroPath(props.tool)} on the card</span>
			</Match>
			<Match when={props.read.kind === "unreadable"}>
				<span class="shp-warn-inline">could not read {toolMacroPath(props.tool)}</span>
			</Match>
		</Switch>
	);
}

/**
 * One session of the screen around one card body.
 *
 * `svc.session()` is a new value after every RESET, and `keyed` makes a new
 * value a new mount: the body is disposed and built again. So everything a body
 * holds for itself — its signals, its armed confirms, the chart it drew — is
 * not reset, it is gone, and what replaces it is what a fresh page load builds
 * (shaping/screenReset.ts `reset-leaves-a-fresh-screen`).
 *
 * One thing a body does NOT hold is how far its card is scrolled: the scroll
 * box is the card's chrome (shell/Panel.tsx `.panel-body`), which is not
 * mounted again. Measured on the mock, #278: a Decay card scrolled 50 px was
 * still at 50 px after RESET, and at 0 after a reload. So each new mount puts
 * its own card's scroll box back to the top.
 *
 * Every body reaches the screen through this: the Lab's one loader
 * (compose/cards.tsx `lazyShaping`) wraps what it hands the registry in it, so
 * a ninth body gets it without asking.
 */
export function ShapingSessionScope(props: { ctx: CardCtx; body: (props: { ctx: CardCtx }) => JSX.Element }): JSX.Element {
	const svc = props.ctx.service("shaping");
	return (
		<Show when={svc.session()} keyed>
			{_session => {
				const body = children(() => <props.body ctx={props.ctx} />);
				onMount(() => {
					const first = body.toArray().find((node): node is Element => node instanceof Element);
					first?.closest(".panel-body")?.scrollTo({ top: 0, behavior: "instant" });
				});
				return <>{body()}</>;
			}}
		</Show>
	);
}

/**
 * Per-tool state of the whole session, what the machine is running right now,
 * and what each step of the workflow is waiting for.
 *
 * Four things are worth saying about the construction.
 *
 * The TOOL PICKER — a `role="group"` row of chips, one per tool the machine
 * reports — is the only control on this card, or any card, that writes
 * `svc.setTool`. It renders disabled rather than omitted when there is one
 * tool or none: an inoperable control at the SAME geometry beats a card whose
 * height depends on how many tools the machine happens to report (Gabe,
 * 2026-08-26). The table beneath it no longer doubles as a picker — filtering
 * it to the one selected tool (below) would have made a per-row "pick" button
 * a second, redundant route to the same signal, which is exactly the kind of
 * duplicate write site `cant-break-by-design` flags on sight.
 *
 * The per-tool TABLE shows one row: `svc.tool()`'s. It used to list every
 * tool so the status card's "whole session" claim was literally true of the
 * table; now that the table is scoped like the other seven cards, seeing
 * another tool's row means picking it, not scrolling to it.
 *
 * `tpost<N>.g` is read for the SELECTED tool only, by the service, at load and
 * after every action that can change it (#286; compose/shapingService.ts
 * `the-tpost-file-is-checked-after-every-action`). The state cell's second
 * line says what it configures; the row that opens under it shows the file's
 * own line. A four-tool machine would otherwise cost four downloads a check,
 * against a board whose HTTP server tolerates very few.
 *
 * APPLIED and CONFIGURED are two facts from two sources (Gabe, 2026-12-09:
 * "applied is the current setting, configured is when it is written to
 * tpost"). The first row is the board's `move.shaping`; the state cell is the
 * tpost file. The results file's `applied` record feeds neither.
 *
 * The step list REPORTS; it does not decide. One `nextStep` call per render
 * produces every row's enabled state, its sentence, its chip and which step
 * is next (shaping/steps.ts, `next-step-comes-from-the-readiness-it-shows`) —
 * GIT_90 round 4 removed the prominent "do this next" button that used to
 * read the same object beside this list (a redundant second `runStep` entry
 * point; Gabe: "awkward navigation"), so each row's own button is now the
 * only way this card starts a step. There is no verdict invented here and no
 * second implementation of a run — the firmware and the planner are the
 * authorities, and the doing cards own the doing.
 *
 * Five states, not two, and the pair that matters is `no card` versus `not
 * yet`: a Capture card the operator removed and a Capture card whose run
 * control has not been written are different problems, and one grey button for
 * both is what made a missing feature read as a broken one.
 */
export function ShapingStatusBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const tools = createMemo(() => props.ctx.om.om.tools.filter(t => t !== null));
	/** The one row the table shows: `svc.tool()`'s, resolved against what the
	 *  machine actually reports rather than assumed present. Empty when the
	 *  selection names no real tool — a fresh session before the object model
	 *  has settled, or a machine whose tools do not start at 0 — which is a
	 *  different fact from "this machine has no tools" and the table's fallback
	 *  says so rather than conflating them. */
	const shownTool = createMemo(() => tools().find(t => t.number === svc.tool()) ?? null);
	/** The table's rows, as an array of zero or one — `<For>` needs a list,
	 *  and this is the one place that turns the single lookup above into one. */
	const shownRows = createMemo((): ReadonlyArray<NonNullable<ReturnType<typeof shownTool>>> => {
		const t = shownTool();
		return t === null ? [] : [t];
	});
	const shaping = (): Shaping => props.ctx.om.om.move.shaping;
	const selected = (): ToolResults => svc.results();
	const message = (): string => statusMessageText(svc.store.error(), svc.problem());
	/** What ABORT did, for the reserved slot in the Steps caption row. "" while
	 *  there is nothing to say, which is also what RESET returns it to. */
	const said = (): string => abortStateText(svc.abortState());
	/** The constant warning (#258): the board reports shaping off. "" while it
	 *  reports a shaper, and until it has reported at all. One predicate
	 *  decides it (shaping/shapingOff.ts) from the board alone: the
	 *  tool's results file is not the machine, and is not asked. */
	const off = (): string => shapingOffText(shapingIsOff(shaping()));
	/** APPLIED (#286): the shaper the board runs now, for the selected tool
	 *  when it is the machine's current tool. From the board alone. */
	const applied = (): Applied => appliedTo(svc.tool(), props.ctx.om.om.state.currentTool, shaping());
	/** CONFIGURED (#286): the shaper in the selected tool's tpost file, from
	 *  the service's read of that file. The results file is not asked. */
	const configured = createMemo(() => configuredOf(svc.macroFor(svc.tool())));
	/** The file's own line where there is one, for the hover: the cell's words
	 *  are short and ellipsised. */
	const configuredHover = (): string => {
		const read = svc.macroFor(svc.tool());
		return read.kind === "line" ? `${toolMacroPath(svc.tool())}: ${read.line}` : `${toolMacroPath(svc.tool())}: ${configuredText(configured())}`;
	};

	const inputsFor = (spec: StepSpec): StepInputs => ({
		refusal: svc.gate(),
		// Two different facts, and telling them apart is what this card gained:
		// `present` is the operator's composition, `offered` is whether that
		// card has a run control yet.
		present: svc.onScreen(spec.ownerCard),
		offered: svc.offers(spec.step),
		// Anything that MOVES is busy while the machine is moving, whichever
		// card asked it to. One machine, one carriage: a Verify offered while a
		// measure run is mid-pass is not a step that could be taken.
		busy: (spec.step === "rank" && svc.ranking()) || (spec.moves && motionBusy(svc.motion())),
		// The five products, each in whatever state its own machine says. This
		// used to be six booleans, and a boolean made "a fingerprint exists" and
		// "a fingerprint valid for ranking" the same value.
		products: products(),
	});

	// ONE readiness pass per render, for the whole card: `nextStep` runs once
	// and the five step rows below all read their entry out of the same
	// `workflow()` call, rather than each recomputing readiness for its own
	// step (shaping/steps.ts, `next-step-comes-from-the-readiness-it-shows` —
	// that invariant used to also cover a prominent "do this next" button
	// reading `workflow().next`; GIT_90 round 4 removed the button as a
	// redundant second `runStep` entry point, so the five rows are this
	// card's only remaining reader).
	/** The five products, from the one pure derivation (evidence/products.ts).
	 *  A memo per body rather than a field on the service: the service is eager
	 *  and every screen pays for what it drags, while this is only ever read
	 *  behind the Shaping screen's dynamic import (#72). */
	const products = createMemo(() => productsFor(selected(), svc.machineNow(), spec => cmd.inputShaping(spec as never)));

	const workflow = createMemo(() => nextStep(inputsFor));

	return (
		<>
			<p class="shp-active">
				<span class="shp-cap">Applied</span>
				{/* One element in every state: the class changes, the box does not. */}
				<span class="shp-applied" classList={{ "shp-mono": applied().kind === "shaper", "shp-nil": applied().kind !== "shaper" }}>
					{appliedText(applied(), svc.tool())}
				</span>
				{/* The shaping-off warning (#258), in a slot that is ALWAYS here:
				    no `<Show>` around it, empty while there is nothing to warn
				    about. It is `.shp-said`, the construction #272 measured for
				    the ABORT sentence two rows down — width from the row's free
				    space, height declared — so the warning arriving or clearing
				    changes the box of nothing. In THIS row because the row says
				    what is applied on the board, and its right-hand side is empty in
				    every state. One line, ellipsised, the whole sentence on hover. */}
				<span class="shp-said" role="status" title={off()}>{off()}</span>
			</p>
			{/* THE tool picker: the ONLY control on the whole screen that calls
			    `svc.setTool` (GitHub #90; verified by grep — see the fix-round-1
			    note in the file header). Sweep used to carry an identical chip
			    row of its own, writing the same signal; it was removed in GIT_90
			    fix round 1 per Gabe's "one picker for the entire screen" — this is
			    what that markup (`.shp-tool-pick` / `.shp-tool-chip`) looked like,
			    now singular rather than duplicated.

			    Disabled, not omitted, at one tool or none — the row's height comes
			    from `.shp-active`'s declared min-height, not from how many chips are
			    in it or whether they answer to a click, so a 1-tool machine's card is
			    the same height as a 4-tool one (Gabe, 2026-08-26). The `<For>`
			    fallback (a single disabled placeholder chip) is what gives a
			    zero-tool machine the same one-chip-tall row instead of an empty group
			    collapsing to nothing. */}
			<div class="shp-active">
				<span class="shp-cap">Tool</span>
				<div class="shp-tool-pick" role="group" aria-label="Tool being tuned">
					<For each={tools()} fallback={<button class="shp-pick shp-tool-chip" disabled>{NONE}</button>}>
						{t => (
							<button
								class="shp-pick shp-tool-chip"
								aria-pressed={svc.tool() === t.number}
								disabled={tools().length <= 1}
								onClick={() => svc.setTool(t.number)}
							>
								T{t.number}
							</button>
						)}
					</For>
				</div>
			</div>
			{/* The tools table lives in a region of DECLARED height (.shp-tools-region,
			    cards/ShapingCards.css) rather than sizing itself from its rows. Opening the tpost
			    disclosure below adds a <tr> INSIDE that box, so it changes the card's
			    content size by nothing at all and the "Steps" list under it does not
			    move — the same construction .om-inspector / .om-tree already use for
			    the object-model tree, which is the app's only other disclosure and has
			    never had this defect. Reported by Gabe 2026-08-28 (#128): "the whole
			    card should be fixed size so expanding the tool row doesn't change the
			    contents size." */}
			<div class="shp-tools-region">
				<table class="shp-table shp-tools">
					<colgroup>
						<col class="shp-c-open" />
						<col class="shp-c-tool" />
						<col class="shp-c-mode" />
						<col class="shp-c-mode" />
						<col class="shp-c-state" />
					</colgroup>
					<thead>
						<tr><th /><th>Tool</th><th>X</th><th>Y</th><th>State</th></tr>
					</thead>
					<tbody>
						{/* One row: `svc.tool()`'s. The picker above is now the only way to
						    look at another tool, so this row no longer needs a "pick" button
						    of its own — a second control writing the same signal the picker
						    writes would be the exact duplicate-write-site this screen's one
						    service exists to rule out. The two fallbacks are two different
						    facts: no tools on the machine, versus a selection that names none
						    of the tools it does have. */}
						<For
							each={shownRows()}
							fallback={
								<tr>
									<td colspan="5" class="shp-nil">
										{tools().length === 0 ? "no tools on this machine" : `T${svc.tool()} is not a tool on this machine`}
									</td>
								</tr>
							}
						>
							{tool => (
								<>
									<tr class="shp-on">
										<td>
											{/* The macro line is a SEPARATE disclosure from selecting the
											    tool. It shows the file's own line; the read behind it is
											    the service's, and opening the row asks again only when
											    that read has not answered or failed. */}
											<button
												class="shp-open"
												aria-expanded={svc.macroOpen(tool.number)}
												aria-label={`Show ${toolMacroPath(tool.number)}`}
												onClick={() => svc.toggleMacro(tool.number)}
											>
												{svc.macroOpen(tool.number) ? "▾" : "▸"}
											</button>
										</td>
										<td><span class="shp-pick">T{tool.number}</span></td>
										<td><ModeCell mode={fingerprintOf(svc.resultsFor(tool.number))?.X ?? null} /></td>
										<td><ModeCell mode={fingerprintOf(svc.resultsFor(tool.number))?.Y ?? null} /></td>
										{/* Two lines, like the mode cells beside it: the word, then what
										    the tpost file configures. Both always present. */}
										<td class="shp-state" title={configuredHover()}>
											{toolProgressText(svc.resultsFor(tool.number), configured())}
											<span class="shp-sub shp-configured">{configuredText(configured())}</span>
										</td>
									</tr>
									<Show when={svc.macroOpen(tool.number)}>
										<tr class="shp-macro-row">
											<td />
											<td colspan="4"><MacroLine tool={tool.number} read={svc.macroFor(tool.number)} /></td>
										</tr>
									</Show>
								</>
							)}
						</For>
					</tbody>
				</table>
			</div>
			{/* The last item of this row is what ABORT did (#272), in a slot that is
			    ALWAYS here: no `<Show>` around it, empty while there is nothing to
			    say. `.shp-said` takes its width from the row's free space and
			    declares its height, so text arriving, changing or clearing (RESET)
			    changes the box of nothing — measured on the mock, every element of
			    the card identical before ABORT, after it and after RESET. It is in
			    this row because the row is the card's vertical centre and its
			    right-hand side is empty in every state; the blank band above it is
			    not, it is where the tpost line opens. One line, ellipsised, the
			    whole sentence on hover. */}
			<p class="shp-active shp-steps-cap">
				<span class="shp-cap">Steps</span>
				<span class="shp-mono">T{svc.tool()}</span>
				<span class="shp-said" role="status" title={said()}>{said()}</span>
			</p>
			{/* Iterated over the REGISTRY, not over the workflow's array: the
			    registry is a module constant, so <For> builds these five rows
			    once and every later poll updates text inside them. Keying on the
			    workflow would hand For a new array of new objects on every poll
			    and rebuild all five rows — the one thing this card must not do
			    while a run is being watched. */}
			<ol class="shp-steps">
				<For each={SHAPING_STEPS}>
					{(spec, i) => {
						const state = createMemo(() => workflow().byStep[spec.step]);
						return (
							<li class="shp-step" classList={{ "shp-step-on": state().status === "next" }}>
								<span class="shp-step-n">{i() + 1}</span>
								<button
									class="fb-tool"
									disabled={!state().readiness.enabled}
									onClick={() => svc.runStep(spec.step)}
								>
									{spec.label}
								</button>
								<span class="shp-chip" data-state={state().status}>{stepStatusText(state().status)}</span>
								<span class="shp-step-note" classList={{ "shp-step-ready": state().readiness.enabled }}>
									{state().readiness.note}
								</span>
							</li>
						);
					}}
				</For>
			</ol>
			{/* Rendered only when there is something to say (#98), and placed LAST:
			    nothing on this card follows it, so a message arriving or clearing
			    moves nothing — not "usually nothing", an actual property of the
			    position, verified at the card's real production height (the
			    rowSpan comment in compose/defs.ts). It used to sit between the
			    Running line and the tool picker, reserved and visibility-hidden
			    whether or not there was a message; a review of that placement
			    found two paths where the message CAN change while the carriage is
			    moving — a rank failure, and a reconnect's forced re-load of every
			    tool's file (compose/services.ts's revision effect) — which is why
			    "moves nothing" replaced "moves rarely" rather than the reverse.
			    The top rule (padding-top + inset box-shadow, `.shp-fact +
			    .shp-fact`'s own idiom) marks it as its own line, not a sixth
			    step. */}
			<Show when={message() !== ""}>
				<p class="shp-msg">{message()}</p>
			</Show>
		</>
	);
}

/* ----------------------------------------------------------------- 2. capture */

/**
 * What the two armed controls on this card are about.
 *
 * ONE armed slot for both, and that is the safety property rather than an
 * economy: arming Save disarms Run and vice versa, because `createArmed` holds
 * a single value. A card with two independent arms can sit with both live, and
 * then the next Enter or Space is one of two different things depending on
 * where focus happens to be.
 *
 * NEITHER variant carries a tool. `run` never did (`RunKind` is measure /
 * sweep / verify, not a head); `save` did until GIT_90 round 3 — see
 * `tool-change-disarms` (compose/services.ts, beside `setTool`). `save()`
 * below reads `svc.tool()` at fire time instead, and `svc.setTool` disarms
 * this whole slot on every tool change, so there is no second copy of "which
 * tool" left in this file to compare against and no way to fire this arm
 * for a tool other than the one on screen at the moment of the click.
 */
type CaptureArm =
	| { readonly kind: "run"; readonly run: RunKind }
	| { readonly kind: "save" };

/**
 * The card that moves the machine.
 *
 * Everything else on this screen reads, fits or draws. This one sends a series
 * of full-speed passes across the bed with nobody's hand on the jog wheel, so
 * the layout is built around one question: can the operator see exactly what
 * will happen before it does?
 *
 *  - the MOTION EDITOR is the same four settings Settings › Input shaping edits,
 *    through the same table and the same gate (shaping/motionFields.ts);
 *  - the MAP draws the polyline `plannedSegments` derives from the very passes
 *    `Procedure` builds its commands from, so it cannot show a different run
 *    from the one an armed confirm would send;
 *  - the RUN control is a `createArmed` two-step whose confirm sentence states
 *    the capture count, the move and the file names, all read off the plan;
 *  - the PROGRESS STRIP reports the run's own events, including the two
 *    failures the capture wait tells apart — a board that finished a capture
 *    and could not write the file, and a board that never captured at all.
 *
 * No G-code is assembled here and none can be. A `Procedure` keeps its commands
 * in `#`-private fields, so this file cannot obtain one to send; the only route
 * to the machine is `Procedure.run`, and its `finally` sends the restore — the
 * tool, and a verify's shaper — whichever way the run ends: finished, failed,
 * or cancelled by the operator. A Measure and a Sweep leave shaping off (#258).
 *
 * Positional stability governs the layout. Every block declares its height: the
 * two editor rows, the map's stage, the run bar, the progress track and the
 * status box. Nothing appears or disappears while a run is watched — the bar
 * fills in place, the sentence changes inside a box that scrolls rather than
 * grows, and the map redraws only when a SETTING changes, never on a poll. The
 * carriage dot is projected separately from the legs for exactly that reason
 * (charts/mapData.ts `mapPoint`).
 */
export function ShapingCaptureBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	// The accelerometer's rate, resolution and address are their own service
	// (shaping/accelService.ts) because Settings needs them without the Lab —
	// the same pool entry, so this card and that one see one sensor reading.
	const accel = props.ctx.service("accel");
	const cfg = (): ShapingConfig => props.ctx.config.config.shaping;
	const defaults = (): ShapingDefaults => cfg().defaults;
	const envelope = (): Envelope | null => cfg().envelope;

	const [kind, setKindNow] = createSignal<RunKind>("measure");
	const [armed, setArmed] = createArmed<CaptureArm>();
	const [name, setName] = createSignal<string | null>(null);
	const [fieldNote, setFieldNote] = createSignal("");

	/** The run's name: the operator's, once they have typed one, otherwise the
	 *  tool's default — so switching tool re-labels the run rather than writing
	 *  T1's captures over T0's. */
	const prefix = (): string => name() ?? defaultPrefix(kind(), svc.tool());
	const safeName = (): string => safePrefix(prefix(), defaultPrefix(kind(), svc.tool()));

	/** Changing which run is being set up disarms: the confirm sentence names
	 *  the run, and a confirm left standing across a change would fire a
	 *  different run from the one it described. */
	const setKind = (next: RunKind): void => {
		setArmed(null);
		setKindNow(next);
	};

	/**
	 * The plans one confirm would execute, and the polyline they trace.
	 *
	 * Built from the envelope in CONFIG, which is the same box `Preconditions`
	 * will carry when the confirm re-reads the machine — and `planProcedure`
	 * refuses `stale` if it changed in between, so the drawing and the run
	 * cannot silently be about different boxes.
	 *
	 * The origin is the first plan's own start, NOT the carriage's position.
	 * Deliberate: the polyline then depends only on the settings, so it is
	 * rebuilt when the operator edits one and never on a poll. Where the
	 * carriage actually is is drawn as its own marker, which is the honest
	 * separation — here is the plan, here is you.
	 */
	/**
	 * The run this card would start, as the thing that can actually be planned.
	 *
	 * `kind()` is what the operator picked; a request is that plus whatever the
	 * run needs. Only `verify` needs anything — the shaper to install — and it
	 * takes `svc.selection()`, the screen's ONE answer to which spec is being
	 * acted on (compose/services.ts). The Apply card writes its line from the
	 * same value, so a run verifies the spec that card would install. With
	 * nothing ranked or verified there is nothing selected, so this falls back
	 * to the measure the card was already showing rather than inventing a spec.
	 */
	const request = createMemo((): RunRequest => {
		if (kind() !== "verify") return { kind: kind() === "sweep" ? "sweep" : "measure" };
		const pick = svc.selection();
		return pick === null ? { kind: "measure" } : { kind: "verify", spec: pick.spec };
	});

	const plans = createMemo((): readonly Plan[] => {
		const env = envelope();
		return env === null ? [] : runPlans(request(), defaults(), env, safeName());
	});

	const segments = createMemo((): readonly PlannedSegment[] => {
		const list = plans();
		const origin = runOrigin(list);
		return origin === null ? [] : plannedSegments(list, origin);
	});

	const view = createMemo((): MapView | null => {
		const env = envelope();
		return env === null ? null : mapView(env, segments());
	});

	/** Where the carriage is, projected through the SAME flip the legs are.
	 *  Null when either axis is not reporting a homed position — an unknown
	 *  position is not a position, and a dot at the origin would be a claim. */
	const carriage = createMemo((): { x: number; y: number } | null => {
		const env = envelope();
		if (env === null) return null;
		const x = planarPosition(props.ctx.om.om, "X");
		const y = planarPosition(props.ctx.om.om, "Y");
		return x === null || y === null ? null : mapPoint(env, { x, y });
	});

	const captureCount = createMemo((): number => plannedCaptureCount(plans()));

	/**
	 * How long the LONGEST pass of this run will record, in seconds.
	 *
	 * The operator used to type a sample count here; the tool derives it now, so
	 * this is what replaces that input — same slot, same row, so the editor does
	 * not change shape. Seconds and not samples, because turning seconds into
	 * M956's S needs the board's M955-reported rate and this card has not asked
	 * for one: the run does, once, before it plans (shaping/runner.ts). Showing a
	 * count derived from an assumed rate would be exactly the silent assumption
	 * the derivation exists to remove.
	 *
	 * The longest rather than each, because a sweep's passes differ by the whole
	 * speed ratio — at 25 mm/s a pass records 8x what it does at 200 — and the
	 * number worth stating before arming is the worst case. Null when the machine
	 * has not reported a travel acceleration, which is also the `no-acceleration`
	 * refusal the confirm would give.
	 */
	const recording = createMemo((): CaptureWindow | null => {
		const list = plans();
		const origin = runOrigin(list);
		return origin === null ? null : longestCapture(list, origin, travelAcceleration(props.ctx.om.om));
	});

	/** The first and last file the run will write — the convention AND the
	 *  extent. Read off the SEGMENTS, which carry the name the M956 will use,
	 *  so this card states file names it did not spell itself. */
	const files = createMemo((): { first: string; last: string } | null =>
		captureNameRange(segments().flatMap(s => (s.kind === "capture" ? [s.file] : []))));

	/**
	 * Why the run control is off, or null when it is live.
	 *
	 * `svc.gate()` is the screen's ONE reading (compose/services.ts) — a fresh
	 * `Preconditions.read` per poll, shared by every control here — so what this
	 * button says and what the status card's step list says about the same
	 * machine come from one place. The two extra conditions are this card's own
	 * and neither is a machine verdict: a run already in flight, and a plan with
	 * nothing in it.
	 */
	const block = createMemo((): string => {
		if (motionBusy(svc.motion())) return "a run is already in flight";
		const refusal = svc.gate();
		if (refusal !== null) return refusalText(refusal);
		if (captureCount() === 0) return refusalText({ kind: "not-measurable" });
		return "";
	});

/**
	 * This screen shows each tool's sampling rate, so it wants the reports.
	 *
	 * It does not ASK for one. When a read goes out is the accel service's
	 * decision — once per tool per connection — and nothing this card does,
	 * being mounted again by a RESET included, can cause one
	 * (compose/accelService.ts
	 * `accel-reports-are-asked-by-the-service-not-by-a-mount`).
	 */
	accel.wantReports();

	const saveable = createMemo((): boolean => {
		const run = svc.runState();
		return run.kind === "fitted" && run.attribution.kind === "machine" && !motionBusy(svc.motion());
	});

	/**
	 * Start the run, or arm it.
	 *
	 * The confirm claims the screen's one motion slot (`beginMotion`) and gets
	 * back the only writer of it plus the two signals that end it. A second run
	 * cannot start while this one holds the slot — not because a button is
	 * disabled, but because there is no reporter to be had.
	 */
	const go = (): void => {
		const want = kind();
		const now = armed();
		if (now === null || now.kind !== "run" || now.run !== want) {
			setArmed({ kind: "run", run: want });
			return;
		}
		setArmed(null);
		const addr = accel.accelFor(svc.tool());
		if (addr === null) return;
		const slot = svc.beginMotion();
		if (slot === null) return;
		// Read ONCE, here. The completion path below decides what the captures
		// ARE from this value, and a memo re-read after a minute of machine
		// time could have moved on to a different candidate — which would file
		// a verify of one shaper as a verify of another.
		const req = request();
		const baseline = fingerprintOf(svc.results());
		const runTool = svc.tool();
		void (async () => {
			const result = await runMotion(req, {
				conn: props.ctx.connector,
				om: () => props.ctx.om.om,
				cfg,
				accel: addr,
				// The SAME `svc.tool()` the accelerometer address was chosen for
				// and the capture prefix was spelled from. Read here rather than
				// inside the run, so the head that gets picked up and the head the
				// captures are named for cannot come from two reads a minute apart.
				tool: runTool,
				prefix: safeName(),
				report: slot.report,
				signal: slot.signal,
				// The operator's ABORT and RESET reach the run through this and
				// nothing else (control/machineAbort.ts).
				stop: slot.stop,
			});
			// A sweep's captures are one move at many speeds and must NOT be
			// aggregated into a fingerprint — the medians would mix speeds. What a
			// sweep produces is a family on the card, so the listing is re-read
			// and the Sweep card's picker finds it.
			if (result.kind === "sweep") {
				if (result.captures.length > 0) slot.listingChanged();
				return;
			}
			if (result.captures.length === 0) return;
			const records = await fitCapturesOf(
				result.captures,
				(csv, axis) => useEngine().fit(csv, axis),
				(done, total) => slot.report({ kind: "fitting", run: result.kind, done, total }),
				slot.remember,
			);
			// Back to the terminal state the run ended in, so the sentence under
			// the bar is the run's outcome and not a stale "fitting 12 of 12".
			slot.report({
				kind: "ended",
				run: result.kind,
				outcome: result.outcome,
				captured: result.captures.length,
				expected: result.captures.length,
				touched: result.touched,
				shaper: result.shaper,
			});
			// What these captures ARE, decided from the request that produced
			// them rather than from anything read afterwards. A verify run
			// measured the machine WITH a shaper on, so its fingerprint must
			// never reach `setMeasurement` — `BatchPurpose` is what makes that
			// unrepresentable rather than merely avoided here.
			// Through the SLOT, not the service: a run RESET dropped while this
			// was fitting has nowhere to deliver to.
			slot.fitted(
				records,
				req.kind === "verify" && baseline !== null
					? { kind: "verify", spec: req.spec, baseline }
					: { kind: "baseline" },
			);
			slot.listingChanged();
		})();
	};

	/**
	 * Write what the run measured against the tool it was run for.
	 *
	 * No attribution choice here, and there never was one to remove: the run
	 * addressed `accelByTool[tool()]` — this tool's own sensor — so the head
	 * these captures belong to is not a choice anybody has to make; `tool` is
	 * `svc.tool()` and nothing else could have run the capture. This card used
	 * to be the contrast for the Decay card's save bar, which chose its
	 * attribution tool independently of `svc.tool()` because a batch there can
	 * be any twelve files off the card. Gabe's ruling 5 (2026-08-26, "filter it
	 * too") closed that gap — Decay's attribution is `svc.tool()` now too — so
	 * both save bars derive their target the same way, and neither is drawn
	 * here as the other's exception.
	 */
	const save = (): void => {
		const now = armed();
		if (now === null || now.kind !== "save") {
			setArmed({ kind: "save" });
			return;
		}
		setArmed(null);
		// Read fresh, at fire time — never carried in the arm (tool-change-
		// disarms, compose/services.ts). A tool switch between arming and this
		// click already cleared `armed` via `svc.setTool`, so reaching here at
		// all means `svc.tool()` is still the tool the operator armed for.
		const tool = svc.tool();
		// Two writers, and which one is not a choice made here: the batch says
		// what it is. A verify batch has no route to `saveMeasurement` and a
		// baseline has none to `saveVerified` (compose/services.ts,
		// `a-shaped-fingerprint-cannot-become-a-baseline`).
		const run = svc.runState();
		if (run.kind === "fitted" && run.purpose.kind === "verify") void svc.saveVerified(tool);
		else void svc.saveMeasurement(tool);
	};

	// The status card's step list does not run anything itself: it calls the
	// owning card's handler, which here ARMS this control. Two clicks either
	// way, and the second one is on the card showing the map — the status card
	// can never be the surface that starts a move.
	svc.offer("measure", () => {
		setKind("measure");
		setArmed({ kind: "run", run: "measure" });
	});
	svc.offer("sweep", () => {
		setKind("sweep");
		setArmed({ kind: "run", run: "sweep" });
	});
	// Verify is not a run the operator configures — it is "re-measure with THAT
	// shaper on", and which shaper comes from the Candidates selection. Same
	// two-press arming as the others, and the second press is still on this
	// card, which is the one showing the map the carriage will follow.
	svc.offer("verify", () => {
		setKind("verify");
		setArmed({ kind: "run", run: "verify" });
	});

	/**
	 * The one sentence under the bar.
	 *
	 * Precedence, and each step of it is a different question: what is about to
	 * happen if you press again (armed), what is happening (a run), why you
	 * cannot start one (the gate), and what this card is for (idle). Every arm
	 * comes out of the one copy table, so nothing here writes a sentence of its
	 * own.
	 */
	const note = createMemo((): string => {
		const arm = armed();
		if (arm !== null && arm.kind === "save") {
			// What is about to be written depends on what the batch IS — a
			// verify adds a comparison and leaves the fingerprint alone. The
			// tool is `svc.tool()`, read here rather than off `arm` — the arm
			// no longer carries one (tool-change-disarms, compose/services.ts).
			const run = svc.runState();
			const tool = svc.tool();
			return armedSaveText(
				run.kind === "fitted" ? run.purpose : { kind: "baseline" },
				tool,
				RESULTS_PATH(tool),
			);
		}
		if (arm !== null) {
			const range = files();
			return armedRunText(
				request(),
				captureCount(),
				defaults().distMm,
				defaults().speedMmS,
				range?.first ?? "—",
				range?.last ?? "—",
			);
		}
		const state = svc.motion();
		if (state.kind === "idle" && block() !== "") return `Cannot run — ${block()}.`;
		return motionStateText(state);
	});

	const bad = (): boolean => motionBad(svc.motion()) || (svc.motion().kind === "idle" && block() !== "");

	return (
		<>
			<dl class="shp-facts">
				<div class="shp-fact">
					<dt>Envelope</dt>
					<dd>
						<Show when={envelope()} fallback={<span class="shp-warn-inline">not set — Settings › Input shaping</span>}>
							{env => <span class="shp-mono">{envelopeText(env())}</span>}
						</Show>
					</dd>
				</div>
				<div class="shp-fact">
					<dt>Sensor</dt>
					<dd>
						<Show
							when={cfg().accelByTool[svc.tool()]}
							fallback={<span class="shp-warn-inline">T{svc.tool()} has no accelerometer mapped</span>}
						>
							{addr => <span class="shp-mono">board.device {addr()}</span>}
						</Show>
					</dd>
				</div>
				{/* What the sensor is sampling at, and therefore the highest
				    frequency anything measured here can show. It belongs beside
				    the address because the two failure modes read alike from a
				    card that shows only one: no accelerometer, and an
				    accelerometer too slow to see what is being asked about.

				    Read-only here on purpose. Setting it is a persistent change
				    to the machine and lives in Settings › Input shaping with its
				    own armed confirm; this is the number an operator needs while
				    planning a run, which is a different job from changing it. */}
				<div class="shp-fact">
					<dt>Sampling</dt>
					<dd>
						<span class="shp-mono" title={reportText(accel.accelReportFor(svc.tool()))}>
							{reportText(accel.accelReportFor(svc.tool()))}
						</span>
					</dd>
				</div>
			</dl>

			{/* The four numbers a run is made of, through the SAME table and the
			    same gate Settings edits them with (shaping/motionFields.ts). Edited
			    here because this is where the map of the run is: changing the
			    distance and watching the cross grow is the gesture, and sending
			    the operator to another screen for it would break it. */}
			<div class="shp-run-fields">
				<span class="shp-cap">Move</span>
				<For each={MOTION_FIELDS}>
					{field => (
						<label class="shp-run-field">
							<input
								type="number"
								class="shp-run-num"
								step={field.step}
								aria-label={field.label}
								value={field.read(defaults())}
								onChange={e => {
									setArmed(null);
									const result = commitMotionField(
										field,
										Number(e.currentTarget.value),
										patch => { props.ctx.config.setShaping({ defaults: patch }); },
										() => props.ctx.config.config.shaping.defaults,
									);
									e.currentTarget.value = String(result.kept);
									setFieldNote(result.note);
								}}
							/>
							<span class="shp-run-unit">{field.short}</span>
						</label>
					)}
				</For>
				{/* Reads, never edits, and takes the slot the Samples input used to
				    — so the row keeps its geometry: one fixed-width tabular number
				    and the word for what it is, at every value including "—". A
				    <div> and not a <label>, because there is no control here to
				    label, and not an <output>, whose implicit live region would
				    announce this on every keystroke in the fields beside it. */}
				<div class="shp-run-field" title="How long the longest pass of this run records">
					<span class="shp-run-num shp-run-fact">
						{/* The fragment is load-bearing. `<Show>` runs its callback once
						    per truthiness change, so a callback that RETURNED a string
						    would compute it once and never again — the figure froze at
						    whatever the first plan said, which is worse than no figure.
						    Inside JSX the expression is compiled into a reactive one and
						    tracks `w()`. Caught in Edge, 2026-08-23: switching Measure to
						    Sweep left 1.05 s on screen for a run whose slowest pass
						    records 3.13 s. */}
						<Show when={recording()} fallback="—">{w => <>{w().captureS.toFixed(2)}</>}</Show>
					</span>
					<span class="shp-run-unit">s/pass</span>
				</div>
			</div>

			<div class="shp-run-fields">
				<span class="shp-cap">Run</span>
				<div class="shp-tool-pick" role="group" aria-label="Which run">
					<For each={RUN_KINDS}>
						{k => (
							<button
								class="shp-pick shp-run-chip"
								aria-pressed={kind() === k}
								onClick={() => setKind(k)}
							>
								{runKindText(k)}
							</button>
						)}
					</For>
				</div>
				<input
					type="text"
					class="fb-input shp-run-name"
					aria-label="Name for this run"
					placeholder={defaultPrefix(kind(), svc.tool())}
					value={prefix()}
					onInput={e => { setArmed(null); setName(e.currentTarget.value); }}
				/>
				<span class="shp-run-count">{captureCount()} captures</span>
			</div>

			{/* The stage declares the drawing's box, so the map never sizes the
			    card and the card never has to be resized when a plan changes. */}
			<div class="shp-map-stage" style={MAP_STAGE_STYLE}>
				<Show
					when={view()}
					fallback={<p class="shp-map-empty">Draw the motion envelope in Settings › Input shaping — nothing may move until you do.</p>}
				>
					{v => (
						<svg class="shp-map" viewBox={v().viewBox} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Planned moves inside the envelope">
							<rect
								class="shp-map-box"
								x={v().box.x}
								y={v().box.y}
								width={v().box.w}
								height={v().box.h}
								stroke-width={v().stroke}
							/>
							<For each={v().legs}>
								{leg => (
									<line
										class={leg.measured ? "shp-map-leg" : "shp-map-travel"}
										x1={leg.x1}
										y1={leg.y1}
										x2={leg.x2}
										y2={leg.y2}
										stroke-width={leg.measured ? v().stroke * 2 : v().stroke}
										stroke-dasharray={leg.measured ? undefined : `${v().marker / 2} ${v().marker / 2}`}
									>
										<title>{leg.label}</title>
									</line>
								)}
							</For>
							{/* The carriage, in its own element and its own memo: it moves
							    on every poll and the legs do not, so redrawing the polyline
							    to move a dot is exactly what this card must not do. */}
							<Show when={carriage()}>
								{here => (
									<circle class="shp-map-here" cx={here().x} cy={here().y} r={v().marker / 2} stroke-width={v().stroke}>
										<title>carriage</title>
									</circle>
								)}
							</Show>
						</svg>
					)}
				</Show>
			</div>
			<p class="shp-map-cap">
				<span>{mapSummary(segments())}</span>
				<span class="shp-mono">{files() === null ? NONE : `${files()!.first} … ${files()!.last}`}</span>
			</p>

			<div class="shp-run-bar">
				<button
					class="fb-tool shp-run-go"
					classList={{ "shp-arming": armed()?.kind === "run" }}
					disabled={block() !== ""}
					onClick={go}
					title={block()}
				>
					{armed()?.kind === "run" ? "Confirm" : `${runKindText(kind())} T${svc.tool()} — ${captureCount()}`}
				</button>
				{/* No Cancel here (Gabe, 2026-12-09, #254: "Remove it"). It was live
				    only while this tab's own run was busy, so it was grey in exactly
				    the states an operator reached for it. Stopping is the Shaping
				    card's ABORT, and un-sticking is its RESET — both in that card's
				    header, both always live (compose/cards.tsx). */}
				<button
					class="fb-tool shp-run-save"
					classList={{ "shp-arming": armed()?.kind === "save" }}
					disabled={!saveable()}
					onClick={save}
				>
					{armed()?.kind === "save" ? "Confirm" : `Save to T${svc.tool()}`}
				</button>
			</div>

			{/* The bar's track is always drawn and always the same height; only the
			    fill's width changes. A percentage, not a length in u — it is a
			    fraction of its own track, so it follows the scale for free. */}
			<div class="shp-run-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(motionProgress(svc.motion()).fraction * 100)}>
				<div class="shp-run-fill" style={{ width: `${motionProgress(svc.motion()).fraction * 100}%` }} />
			</div>
			{/* Fixed height and it SCROLLS rather than growing. A failure sentence
			    from the run can be long — it names the file that never appeared and
			    the directory it was not in — and truncating it would throw away the
			    half that says which of the two things went wrong. */}
			<p class="shp-run-note" role="status" classList={{ "shp-warn-inline": bad() }}>
				{note()}
				<Show when={fieldNote() !== ""}>{n => <span class="shp-warn-inline"> {n()}</span>}</Show>
			</p>
		</>
	);
}

/* ------------------------------------------------------------------- 3. decay */

/**
 * One pickable row, whichever of the three places it came from. The table has
 * one body, so the three sources cannot lay out differently.
 *
 * `live` is NOT optional, and that is the whole of GitHub #59's second half. A
 * row used to be built out of a stored fit and a file name, neither of which
 * is a claim about the SD card, so a capture whose CSV had been deleted
 * rendered pixel for pixel as one that was still there. Liveness is now a
 * field like any other: a row cannot be constructed without asking, because
 * there is no row without the answer.
 */
type DecayRow = {
	readonly key: string;
	readonly ref: CaptureRef;
	readonly file: string;
	readonly tag: string;
	readonly origin: DecaySource;
	readonly when: string;
	readonly live: Liveness;
	readonly fit: Mode | NoFit | null;
	readonly problem: string;
};

/** What the card is currently able to draw. A discriminated union rather than
 *  a value plus two booleans: "loading and also failed" must not be sayable. */
type Analysis =
	| { readonly kind: "idle" }
	| { readonly kind: "loading" }
	| { readonly kind: "ok"; readonly result: FitResult }
	| { readonly kind: "failed"; readonly why: string };

/**
 * Which set of captures the list is showing.
 *
 * Three, and they are genuinely three different collections rather than one
 * list with tags: what this tool's results file records, what the board's SD
 * card holds, and what the operator dragged in this session. All three can be
 * ticked and fitted — where a capture's bytes come from is the loader's
 * business, and it answers for all three. What only the first two can do is be
 * SAVED against a tool; see `BatchAttribution`.
 */
type DecaySource = CaptureSource;

const SOURCES: readonly DecaySource[] = ["tool", "board", "imported"];

/** The chart's key, as fixed rows. Colours live in ShapingCards.css beside the ones the
 *  chart reads through themeColors, so there is one place per line. */
const DECAY_KEY = [
	{ cls: "shp-key-raw", label: "raw g" },
	{ cls: "shp-key-ring", label: "ring" },
	{ cls: "shp-key-env", label: "fitted ζ" },
	{ cls: "shp-key-stop", label: "stop" },
] as const;

const AXES: readonly Axis[] = ["X", "Y"];

/**
 * At most this many NAMED families are offered as one-click filters. The
 * residual bucket sits beside them in a place of its own, so the row holds
 * four buttons and always the same four.
 *
 * Three, and the number is a MEASUREMENT rather than a taste: every control on
 * the filter row is a declared width, so the row's contribution to the card's
 * minimum width is arithmetic — 22u of input, 19u per named chip, 16u for the
 * residual, 16u of Rescan and 2u per gap, which is 121u, just inside the 123u
 * the captures table already asks for. The table therefore stays the widest
 * thing on the card and the chip row costs nothing.
 *
 * The residual took the place of the old `N of M` readout rather than being
 * added beside it, and that is what kept the arithmetic where it was — a
 * fourth NAMED chip would put the row at 140u and make it, absurdly, the
 * card's minimum width. Neither number went missing: M is on the source chip
 * (`Board (276)`) and N is on the Select button under the table, which reads
 * `Select 276` because that is exactly what it would select.
 */
const PREFIX_CHIPS = 3;

/** `2026-08-23T09:14:02` as the day and time a person reads. Total over a
 *  transport that gives no date, which is the case for every row that did not
 *  come off the board. */
function shortWhen(date: string | undefined): string {
	if (date === undefined || date === "") return NONE;
	const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(date);
	return m === null ? date.slice(0, 16) : `${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
}

/** What a row with no Mode has to say for itself, in one short cell. A capture
 *  nobody has fitted yet says so rather than pretending — except an import,
 *  which is fitted the moment it arrives, so a blank one is still in flight. */
function rowReason(row: DecayRow): string {
	if (row.problem !== "") return row.problem;
	if (row.fit === null) return row.origin === "imported" ? "fitting…" : "not fitted";
	return fitReasonText(row.fit);
}

/**
 * A row's tooltip: where its bytes are, and what its liveness has to add.
 *
 * The liveness half is silent for a row that is fine (`livenessNote` returns
 * the empty string for `held` and `live`), so hovering 259 healthy board rows
 * says exactly what it said before — the path on the card.
 */
function rowTitle(row: DecayRow): string {
	const where = row.origin === "imported" ? `${row.file} — imported from this computer` : accelPath(row.file);
	const note = livenessNote(row.live, row.file);
	return note === "" ? where : `${where} — ${note}`;
}

/**
 * One capture at a time: the raw trace, the stop the fitter found in it, the
 * band-limited ring the fit was taken over and the fitted envelope laid over
 * it — with the numbers beside the curve they were taken from.
 *
 * Three places a capture can come from, and the difference between them is not
 * cosmetic.
 *
 *  - The TOOL's results file, which names captures a previous session fitted.
 *  - The BOARD's own `0:/sys/accelerometer`, written by `M956`. Gabe's machine
 *    holds 276 of these going back to May; until a results file exists nothing
 *    names any of them, so the directory listing is the only way in. These are
 *    that machine's captures, in the canonical place, which is why they and
 *    only they can be attributed to a tool.
 *  - IMPORTED CSVs off the operator's own computer. Those are drawn and never
 *    attributed: a file from another machine or another day recorded as this
 *    tool's data would make its next fingerprint a mixture of two machines.
 *
 * Everything reaches the engine by one route whatever its origin — the cached
 * loader (shaping/captures.ts) then the worker's `parseCapture` → `detectStop`
 * → `fitDecay`. Nothing on this card is copied from anywhere; every number is
 * one this UI computed from those bytes.
 *
 * Positional stability governs the layout. The plot is built once and fed by
 * `setData`, the facts column reserves every row it can show, the verdict and
 * the batch report sit in boxes of fixed height, and the filter and batch rows
 * are present whichever source is showing rather than appearing with it — so
 * switching source, switching capture, switching axis, or picking one that
 * does not fit moves nothing. The alternative was a card that jumps every time
 * the operator clicks the next row of a 276-row list, which is the one gesture
 * this card exists for.
 */
export function ShapingDecayBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const [source, setSourceNow] = createSignal<DecaySource>("tool");
	const [query, setQuery] = createSignal("");
	/** The lit chip's key, separate from the text filter because the two ask
	 *  different questions: the query narrows the listing, the chip picks one
	 *  bucket of what is left. What is LIT comes back from `familyView`, not
	 *  from here — a key naming no bucket reads as nothing lit. */
	const [family, setFamily] = createSignal<string | null>(null);
	const [selected, setSelected] = createSignal<ReadonlySet<string>>(new Set<string>());
	// `true`, not a tool number: the target is `svc.tool()`, read fresh at fire
	// time (tool-change-disarms, compose/services.ts) — carrying a copy here
	// is the exact duplicate that invariant exists to make unrepresentable.
	const [armed, setArmed] = createArmed<true>();

	/** Switching TO the board is the act that asks for the listing — never a
	 *  render, and never on mount. 276 entries is several `rr_filelist` pages
	 *  against a server that tolerates very few requests. */
	const setSource = (next: DecaySource): void => {
		setSourceNow(next);
		if (next === "board") svc.wantBoard();
	};

	/**
	 * Every fit this SESSION has taken, by file name — not just the current
	 * batch's.
	 *
	 * It reads the service's cache rather than `runState`, and that is the whole
	 * fix for "the data is lost when you change the filter" (Gabe, 2026-08-23).
	 * `clearRun` fires on every selection change, correctly — a summary reading
	 * "fitted 12 of 12" beside a changed set of ticks is a stale claim — but the
	 * NUMBERS are not a claim about the selection. A fit is a pure function of a
	 * file's bytes, so a row shows its frequency if this session has ever fitted
	 * that file, whichever chip is lit.
	 */
	const batchFits = (): ReadonlyMap<string, Mode | NoFit> => svc.fits();

	const allRows = createMemo((): readonly DecayRow[] => {
		switch (source()) {
			case "tool":
				return capturesOf(svc.results()).map((c): DecayRow => {
					const ref = boardRef(c.file);
					return {
						key: ref.key,
						ref,
						file: c.file,
						tag: `${c.axis}${c.dir}${c.rep}`,
						origin: "tool",
						when: NONE,
						live: svc.liveness(ref),
						// THIS session's fit wins over the stored one. #33 replaced the
						// estimator on 2026-08-23, so what a results file records may
						// have been computed by a fitter that no longer exists; re-fit a
						// tool row and the row shows the number the app would write, not
						// the one it is about to replace.
						fit: batchFits().get(ref.key) ?? c.fit,
						problem: "",
					};
				});
			case "board":
				return svc.board().map((entry): DecayRow => {
					const parts = captureNameParts(entry.name);
					const ref = boardRef(entry.name);
					return {
						key: ref.key,
						ref,
						file: entry.name,
						tag: parts.matched ? `${parts.axis}${parts.dir}${parts.rep}` : NONE,
						origin: "board",
						when: shortWhen(entry.date),
						live: svc.liveness(ref),
						fit: batchFits().get(ref.key) ?? null,
						problem: "",
					};
				});
			case "imported":
				return svc.imports().map((c): DecayRow => ({
					key: c.ref.key,
					ref: c.ref,
					file: c.ref.file,
					tag: `${c.axis}${c.dir}${c.rep}`,
					origin: "imported",
					when: NONE,
					live: svc.liveness(c.ref),
					fit: batchFits().get(c.ref.key) ?? c.fit,
					problem: c.problem,
				}));
		}
	});

	/** What the text filter admits. The chips partition THIS rather than the
	 *  whole listing, so a chip's number is true while a query is typed too. */
	const queried = createMemo((): readonly DecayRow[] => allRows().filter(r => matchesQuery(r.file, query())));

	/**
	 * The chip row and the rows under it, from ONE call.
	 *
	 * `familyView` returns buckets that HOLD their rows, and `shown` is one of
	 * those very arrays — so the number on a chip is the length of the list
	 * clicking it produces, and the buckets sum to `queried()`. That is the
	 * whole fix for "each crumb button filter presents too small numbers so
	 * they don't sum to 259" (Gabe, 2026-08-23): the label and the action used
	 * to be two expressions, and the `ring1_` chip said 60 while producing 12.
	 */
	const browse = createMemo(() => familyView(queried(), PREFIX_CHIPS, family()));

	/**
	 * The chip row, always the same four buttons.
	 *
	 * Padded with empty slots because the number of families depends on the
	 * source — the board has three, the tool's twelve captures have one — and a
	 * row that gains and loses buttons moves the search box beside it every time
	 * the operator changes source. Measured: the input went 192px to 352px and
	 * two chips slid 160px sideways.
	 *
	 * The residual is NOT one of these slots; it has its own fixed place at the
	 * end of the row, so it never moves when a source has fewer families.
	 */
	const chipSlots = createMemo((): ReadonlyArray<CaptureFamily<DecayRow> | null> => {
		const found = browse().families;
		return Array.from({ length: PREFIX_CHIPS }, (_, i) => found[i] ?? null);
	});

	const rows = (): readonly DecayRow[] => browse().shown;

	const counts = createMemo(() => ({
		tool: capturesOf(svc.results()).length,
		board: svc.board().length,
		imported: svc.imports().length,
	}));

	/**
	 * Whether Rescan may be pressed, and what pressing it would do — ONE value,
	 * so the button's disabled state and the sentence under it are the same
	 * answer rather than two expressions that agree today.
	 *
	 * Rescan re-lists `ACCEL_DIR` and nothing else, which means three different
	 * things to the three sources (shaping/captures.ts `Rescan`). It used to be
	 * `disabled={source() !== "board"}` with no explanation anywhere, which on
	 * the Tool source was wrong twice over: re-listing the directory is exactly
	 * how a tool row learns whether its capture is still there, and a control
	 * greyed out in silence cannot be told from one that is broken.
	 */
	const rescan = createMemo(() => rescanReadiness(source(), svc.tool(), svc.boardState()));

	/**
	 * The capture the chart is drawing — resolved against the UNFILTERED list.
	 *
	 * The filter and the family chips exist to FIND a row; they do not decide
	 * what is on screen. Resolving against `rows()` meant that clicking a chip
	 * that excluded the picked capture blanked the chart and every number beside
	 * it, even though the selection itself was intact (Gabe, 2026-08-23). A
	 * capture the operator deliberately picked stays drawn until they pick
	 * another one.
	 *
	 * Still scoped to the current SOURCE, and deliberately: the three sources
	 * are three different collections rather than one list with tags, and the
	 * key already carries which — a `board:` key cannot resolve inside the
	 * imported list, so a source switch is a genuine change of what there is to
	 * pick from rather than a filter over it.
	 */
	const resolved = createMemo(() => resolvePick(allRows(), rows(), svc.capturePick()));
	const picked = (): DecayRow | null => resolved().picked;
	/** True when the drawn capture is not among the rows the filter is showing.
	 *  One line says so, rather than leaving a chart with no highlighted row and
	 *  no reason for it. */
	const pickedHidden = (): boolean => resolved().hidden;

	/**
	 * Which axis of the picked capture to draw. Set when a row is picked, from
	 * the file name where the name says (`ring1_Yp2.csv` is Y), and switchable
	 * either way afterwards — an operator looking at a capture is entitled to
	 * ask what the OTHER axis did during the same move.
	 */
	const [axis, setAxis] = createSignal<Axis>("X");

	const pick = (row: DecayRow): void => {
		svc.setCapturePick(row.key);
		setAxis(captureNameParts(row.file).axis);
	};

	const [analysis, setAnalysis] = createSignal<Analysis>({ kind: "idle" });

	/**
	 * Load the picked capture and fit it, once per (capture, axis).
	 *
	 * `generation` is what makes a fast click down a list safe: a reply that
	 * arrives after the operator has moved on is discarded rather than painted,
	 * so the chart can never show capture 3's curve under capture 7's heading.
	 * A download and a worker round-trip both take long enough for that
	 * ordering to matter, and neither returns in a guaranteed order.
	 */
	let generation = 0;
	createEffect(() => {
		const row = picked();
		const want = axis();
		const mine = ++generation;
		if (row === null) {
			setAnalysis({ kind: "idle" });
			return;
		}
		// The row already KNOWS there is no file; this is reading its liveness,
		// not inferring one. Worth a branch for two reasons: it spares an
		// embedded HTTP server a request that is certain to 404, and it puts the
		// deletion in the verdict box in words instead of a transport error the
		// operator has to decode.
		if (row.live.kind === "gone") {
			setAnalysis({ kind: "failed", why: livenessNote(row.live, row.file) });
			return;
		}
		setAnalysis({ kind: "loading" });
		void (async () => {
			try {
				const text = await svc.loadCapture(row.ref);
				const result = await useEngine().fit(text, want);
				if (mine === generation) setAnalysis({ kind: "ok", result });
			} catch (err) {
				// The engine's own words for a ParseError (worker.ts `describe`):
				// "has 47 accelerometer overflows — repeat it" is actionable and
				// "could not read the capture" is not.
				if (mine === generation) setAnalysis({ kind: "failed", why: err instanceof Error ? err.message : String(err) });
			}
		})();
	});

	const view = createMemo((): DecayView | null => {
		const a = analysis();
		return a.kind === "ok" ? decaySeries(a.result) : null;
	});

	/** The fit the FACTS column reads: the one the chart was drawn from, never
	 *  the row's stored copy, so the two cannot disagree about the same axis. */
	const shownMode = createMemo((): Mode | null => {
		const a = analysis();
		return a.kind === "ok" && isMode(a.result.fit) ? a.result.fit : null;
	});

	/** The analysed capture itself, for the facts that are about the FILE
	 *  rather than the fit (its sample rate and length). */
	const analysed = createMemo((): FitResult | null => {
		const a = analysis();
		return a.kind === "ok" ? a.result : null;
	});

	/** One sentence, always. Which of the four states the card is in decides
	 *  what it says; that it says exactly one is what keeps the box still. */
	const verdict = createMemo((): string => {
		const a = analysis();
		switch (a.kind) {
			case "idle":
				return "Pick a capture below, or import a CSV from this computer, to see its ring-down.";
			case "loading":
				return "Reading the capture…";
			case "failed":
				return a.why;
			case "ok": {
				const note = view()?.note ?? "";
				// The one case where the chart and the list disagree about what is
				// interesting. Appended rather than replacing the fit's own verdict:
				// the numbers are still the point, this is why no row is lit.
				return pickedHidden() ? `${note} (${picked()?.file ?? ""} is hidden by the filter.)` : note;
			}
		}
	});

	/* --------------------------------------------------------- selection */

	/**
	 * The captures the tick boxes name.
	 *
	 * Origin is not consulted, here or on the checkbox. A row's origin decides
	 * where its BYTES come from, and the loader answers that for all three: a
	 * tool row and a board row name the same file in `0:/sys/accelerometer` and
	 * download identically, and an import is already in memory. Gating
	 * selection on it left twelve visible tool rows with no checkbox beside a
	 * button reading "Fit 0" (Gabe, 2026-08-23) — and no way in the app to
	 * re-fit a `tool<N>.json` written by the estimator #33 replaced.
	 *
	 * Whether the result may be SAVED against a tool is the other question, and
	 * it is answered where it belongs: `BatchAttribution`, from the refs.
	 *
	 * Keyed by `key`, not by file name: two imports can be called
	 * `ring1_Xp0.csv` and a tick on one must not fit the other.
	 */
	const chosen = createMemo((): readonly CaptureRef[] => chosenCaptures(rows(), selected()));

	const toggle = (key: string): void => {
		setSelected(prev => {
			const next = new Set(prev);
			if (next.has(key)) next.delete(key);
			else next.add(key);
			return next;
		});
		svc.clearRun();
	};
	const selectShown = (): void => {
		setSelected(new Set(rows().map(r => r.key)));
		svc.clearRun();
	};
	const clearSelection = (): void => {
		setSelected(new Set<string>());
		svc.clearRun();
	};

	/**
	 * A fit that may be WRITTEN — not merely one that exists.
	 *
	 * The Save button reads this, so the one state that has to be told apart is
	 * "fitted, and these were this machine's own captures". An imported batch
	 * fits and draws like any other and simply has nothing to attribute, which
	 * the batch line says in words beside the greyed button.
	 */
	const attributable = createMemo(() => {
		const run = svc.runState();
		return run.kind === "fitted" && run.attribution.kind === "machine" ? run : null;
	});

	/**
	 * What the batch is doing, in one line that is always present.
	 *
	 * The "n of m contributed" is the load-bearing part. `aggregate` takes the
	 * median of the fits that SUCCEEDED, so a capture the fitter declined —
	 * `ring1_Xp1.csv` is one, and the reason is GitHub #33's to settle — is
	 * absent from the numbers and present in the file. A fingerprint built from
	 * 11 of 12 and one built from 12 of 12 look identical unless the card says
	 * which it is.
	 */
	const batchReport = createMemo((): string => {
		const run = svc.runState();
		switch (run.kind) {
			case "idle":
				return rows().length > MAX_BATCH
					? `${rows().length} captures shown. Filter to one measurement run — at most ${MAX_BATCH} — before selecting: a fingerprint is the median of one session, not of everything the card has ever held.`
					: "Tick the captures of one measurement run, fit them, and write the fingerprint to a tool.";
			case "running":
				return `Fitting ${run.done + 1} of ${run.total}: ${run.file}`;
			case "fitted":
				// The attribution's sentence is APPENDED to the numbers rather than
				// replacing them: an imported batch still fitted, and its medians are
				// the point of looking at it. What it cannot do is be written.
				return run.attribution.kind === "machine"
					? batchSummaryText(run.contributed, run.total, run.fingerprint)
					: `${batchSummaryText(run.contributed, run.total, run.fingerprint)} ${run.attribution.why}`;
			case "saving":
				return `Writing ${RESULTS_PATH(run.tool)}…`;
			case "saved":
				return `Saved to ${RESULTS_PATH(run.tool)}: T${run.tool}'s fingerprint, from ${run.contributed} of ${run.total} captures.`;
			case "failed":
				return run.why;
		}
	});

	/**
	 * `armed()` is `true | null`, not a tool number, so there is no "T0 is
	 * falsy" trap left to word around — this USED to wrap a `{tool}` object for
	 * exactly that reason, back when the arm carried the tool at all. It no
	 * longer does (tool-change-disarms, compose/services.ts): the target is
	 * `svc.tool()`, read fresh below and in the confirm sentence, and
	 * `svc.setTool` clears this arm outright on any tool change — reaching
	 * `save()`'s fire branch at all already means `svc.tool()` is still the
	 * tool this arm was made for.
	 */
	const saveLabel = createMemo((): string => (armed() !== null ? "Confirm" : `Save to T${svc.tool()}`));

	const save = (): void => {
		if (armed() === null) {
			setArmed(true);
			return;
		}
		setArmed(null);
		void svc.saveMeasurement(svc.tool());
	};

	const onFiles = (event: Event & { currentTarget: HTMLInputElement }): void => {
		const input = event.currentTarget;
		const files = Array.from(input.files ?? []);
		// Cleared so re-picking the same file fires a change event again — the
		// obvious second gesture after re-running a capture under the same name.
		input.value = "";
		// Begun here, with the gesture, and not after the first file is read: a
		// file that arrives after a RESET is then not imported (#278).
		const add = svc.beginImport();
		void (async () => {
			let first: string | null = null;
			for (const file of files) {
				const key = add(file.name, await file.text());
				first ??= key;
			}
			// Land on the first of a batch rather than the last: a dozen files
			// dropped at once read top-down, and the list is in that order.
			if (first !== null) {
				setSource("imported");
				svc.setCapturePick(first);
				setAxis(captureNameParts(files[0]?.name ?? "").axis);
			}
		})();
	};

	/*
	 * The card in two parts, each written ONCE and placed by the layout switch
	 * at the end (#266). Both layouts call the same two functions, so a row's
	 * pick, a tick and the filter are the same code whichever is showing.
	 */
	const graphPart = (): JSX.Element => (
		<>
			<div class="shp-decay-figure">
				<div class="shp-decay-stage">
					<DecayChart view={view} />
					{/* Out of flow, so the message that appears when there is nothing
					    to draw costs no height and its arrival moves nothing. */}
					<Show when={view() === null}>
						<p class="shp-decay-empty">
							<Switch fallback="No capture selected">
								<Match when={analysis().kind === "loading"}>Reading…</Match>
								<Match when={analysis().kind === "failed"}>Nothing to draw</Match>
							</Switch>
						</p>
					</Show>
				</div>
				<div class="shp-decay-side">
					<dl class="shp-facts shp-decay-facts">
						<div class="shp-fact">
							<dt>Frequency</dt>
							<dd><Show when={shownMode()} fallback={<span class="shp-nil">{NONE}</span>}>{m => hz1(m().f)}</Show></dd>
						</div>
						<div class="shp-fact">
							<dt>Damping</dt>
							<dd><Show when={shownMode()} fallback={<span class="shp-nil">{NONE}</span>}>{m => zeta3(m().zeta)}</Show></dd>
						</div>
						<div class="shp-fact">
							<dt>Peak</dt>
							<dd><Show when={shownMode()} fallback={<span class="shp-nil">{NONE}</span>}>{m => g3(m().peakG)}</Show></dd>
						</div>
						<div class="shp-fact">
							<dt>Cycles</dt>
							<dd>
								<Show when={view()?.cycles ?? null} fallback={<span class="shp-nil">{NONE}</span>}>
									{c => <>{c().sustained.toFixed(2)} / {c().needed}</>}
								</Show>
							</dd>
						</div>
						<div class="shp-fact">
							<dt>Capture</dt>
							<dd>
								<Show when={analysed()} fallback={<span class="shp-nil">{NONE}</span>}>
									{r => <>{Math.round(r().rate)} Hz · {r().x.length}</>}
								</Show>
							</dd>
						</div>
					</dl>
					<ul class="shp-key">
						<For each={DECAY_KEY}>
							{item => <li class="shp-key-item" classList={{ [item.cls]: true }}>{item.label}</li>}
						</For>
					</ul>
				</div>
			</div>
			{/* Fixed height, so a two-line verdict and a one-line verdict leave the
			    table in the same place. The full text is on the title for the case
			    where a narrow card cannot show all of it. */}
			<p class="shp-decay-note" title={verdict()}>{verdict()}</p>
		</>
	);
	const listPart = (): JSX.Element => (
		<>
			<div class="shp-decay-controls">
				<label class="fb-tool shp-import">
					Import CSV…
					<input type="file" accept=".csv,text/csv" multiple onChange={onFiles} />
				</label>
				<div class="shp-src-pick" role="group" aria-label="Capture source">
					<For each={SOURCES}>
						{s => (
							<button
								class="shp-pick shp-src"
								aria-pressed={source() === s}
								aria-label={`${captureSourceLabel(s, svc.tool())}: ${counts()[s]} captures`}
								onClick={() => setSource(s)}
							>
								{/* Parenthesised, because on a Duet a bare "Board 259" reads as CAN
								    address 259 and "T0 12" as twelve of something. The number is a
								    count of captures. The tool source names its tool, so a row
								    under it is attributable to a head by looking. */}
								{captureSourceLabel(s, svc.tool())} <span class="shp-src-n">({counts()[s]})</span>
							</button>
						)}
					</For>
				</div>
				<div class="shp-axis-pick" role="group" aria-label="Axis to fit">
					<For each={AXES}>
						{a => (
							<button
								class="shp-pick"
								aria-pressed={axis() === a}
								disabled={picked() === null}
								onClick={() => setAxis(a)}
							>
								{a}
							</button>
						)}
					</For>
				</div>
			</div>
			{/* Always present, whichever source is showing: 276 files need it, and a
			    row that appears with the board would move the table under it. */}
			<div class="shp-decay-filter">
				<input
					class="fb-input grow"
					type="search"
					placeholder="filter by name"
					aria-label="Filter captures by name"
					value={query()}
					onInput={e => setQuery(e.currentTarget.value)}
				/>
				<For each={chipSlots()}>
					{slot => (
						<Show
							when={slot}
							fallback={<button class="shp-pick shp-prefix" disabled aria-hidden="true" tabindex="-1" />}
						>
							{p => (
								<button
									class="shp-pick shp-prefix"
									aria-pressed={browse().lit === p().key}
									aria-label={`${p().label}: ${p().rows.length} captures`}
									onClick={() => setFamily(browse().lit === p().key ? null : p().key)}
									title={`${p().rows.length} captures whose name starts ${p().label}`}
								>
									<span class="shp-prefix-name">{p().label}</span>
									{/* The number IS the bucket's length — same array the click
									    renders — so it cannot describe a different set. */}
									<span class="shp-prefix-n">{p().rows.length}</span>
								</button>
							)}
						</Show>
					)}
				</For>
				{/* Everything the named families did not take, in the place the old
				    "N of M" readout held. Without it 118 of Gabe's 259 files were in
				    no bucket and nothing said so; with it the four numbers sum to the
				    listing, which is how an operator sees that nothing is hidden. */}
				<Show
					when={browse().rest}
					fallback={<button class="shp-pick shp-prefix shp-rest" disabled aria-hidden="true" tabindex="-1" />}
				>
					{r => (
						<button
							class="shp-pick shp-prefix shp-rest"
							aria-pressed={browse().lit === r().key}
							aria-label={`Everything else: ${r().rows.length} captures`}
							onClick={() => setFamily(browse().lit === r().key ? null : r().key)}
							title={`${r().rows.length} captures in no family the row names`}
						>
							<span class="shp-prefix-name">{r().label}</span>
							<span class="shp-prefix-n">{r().rows.length}</span>
						</button>
					)}
				</Show>
				{/* Disabled from the readiness, never from the source directly, and
				    carrying the readiness's own sentence on the title as well as in
				    the slot below — one value, so the grey and the reason cannot
				    describe different states. */}
				<button
					class="fb-tool shp-rescan"
					disabled={!rescan().enabled}
					title={rescanNoteText(rescan().rescan)}
					onClick={() => svc.refreshBoard()}
				>
					{svc.boardState() === "unread" ? "Scan" : "Rescan"}
				</button>
			</div>
			{/* Two lines high in every state, present for every source, and holding
			    a sentence whether Rescan is enabled or not — so the explanation
			    arriving moves nothing, which is the same rule the verdict box and
			    the batch report follow. It is also where a marked-missing row is
			    explained: the mark is in the table, the meaning is here. */}
			<p class="shp-listing-note" title={rescanNoteText(rescan().rescan)}>{rescanNoteText(rescan().rescan)}</p>
			<div class="shp-scroll">
			<table class="shp-table shp-captures">
				<colgroup>
					<col class="shp-c-sel" />
					<col class="shp-c-file" />
					<col class="shp-c-when" />
					<col class="shp-c-ax" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
				</colgroup>
				<thead>
					<tr>
						<th />
						<th>Capture</th>
						<th>When</th>
						<th>Axis</th>
						<th class="shp-num">f</th>
						<th class="shp-num">ζ</th>
						<th class="shp-num">peak</th>
					</tr>
				</thead>
				<tbody>
					<For
						each={rows()}
						fallback={
							<tr>
								<td colspan="7" class="shp-nil">
									<Switch fallback="Nothing here matches the filter.">
										<Match when={svc.boardState() === "reading" && source() === "board"}>Listing {ACCEL_DIR}…</Match>
										<Match when={svc.boardState() === "failed" && source() === "board"}>{svc.boardError()}</Match>
										<Match when={allRows().length === 0 && source() === "tool"}>
											T{svc.tool()} has no measurement. Fingerprint one from the board captures.
										</Match>
										<Match when={allRows().length === 0 && source() === "imported"}>
											Nothing imported this session.
										</Match>
										<Match when={allRows().length === 0 && source() === "board"}>
											{ACCEL_DIR} holds no CSVs.
										</Match>
									</Switch>
								</td>
							</tr>
						}
					>
						{row => (
							<tr classList={{ "shp-on": svc.capturePick() === row.key }}>
								<td>
									{/* Every row, whatever its origin. All three can supply
									    bytes; whether the fit may be SAVED is settled by
									    BatchAttribution, not by whether you may tick a box. */}
									<input
										type="checkbox"
										class="shp-check"
										aria-label={`Include ${row.file} in the fingerprint`}
										checked={selected().has(row.key)}
										onChange={() => toggle(row.key)}
									/>
								</td>
								<td>
									{/* A dead reference is struck through and in the fault
									    colour — not colour alone, and not a slot that appears —
									    and its name still says what it is. The numbers to the
									    right are untouched: the fit is a real measurement of a
									    real move, and only the redraw died with the file. */}
									<button
										class="shp-pick shp-pick-wide"
										classList={{ "shp-imported": row.origin === "imported", "shp-gone": row.live.kind === "gone" }}
										aria-pressed={svc.capturePick() === row.key}
										onClick={() => pick(row)}
										title={rowTitle(row)}
									>
										{row.file}
									</button>
								</td>
								{/* The reserved slot the mark lives in. It held an em dash for
								    every tool row, which is exactly how a deleted capture passed
								    for a live one; `captureWhenText` is the one place that
								    decides between the date and the word. */}
								<td class="shp-mono shp-when" classList={{ "shp-gone-when": row.live.kind === "gone" }}>{captureWhenText(row.when, row.live)}</td>
								<td class="shp-mono">{row.tag}</td>
								<Show
									when={row.fit !== null && isMode(row.fit) ? row.fit : null}
									fallback={<td class="shp-num shp-nil" colspan="3">{rowReason(row)}</td>}
								>
									{mode => (
										<>
											<td class="shp-num">{mode().f.toFixed(1)}</td>
											<td class="shp-num">{mode().zeta.toFixed(3)}</td>
											<td class="shp-num">{mode().peakG.toFixed(3)}</td>
										</>
									)}
								</Show>
							</tr>
						)}
					</For>
				</tbody>
			</table>
			</div>
			{/*
			  The attribution bar. Attribution FOLLOWS the screen's shared tool
			  (Gabe, 2026-08-26, GIT_90 fix round 1) — "filter it too" — reversing
			  the deliberate independence this comment used to argue for: a select
			  here used to let the operator view one tool while filing a batch
			  under another, on the reasoning that `svc.tool()` was merely "where
			  the screen is looking". That reasoning is exactly what "one picker
			  for the entire screen so everything implicitly uses the chosen tool"
			  rules out — a second place to name a tool was a second answer to the
			  same question the picker exists to make singular. There is nothing
			  left here that can go stale: `svc.tool()` is read fresh, never
			  snapshotted into a local signal, so a tool switch elsewhere on the
			  screen cannot leave this bar pointed at a tool the screen has moved
			  on from. Save arms first (control/armed.ts, so Escape backs out).
			*/}
			<div class="shp-batch">
				<button class="fb-tool shp-pick-n" disabled={rows().length === 0 || rows().length > MAX_BATCH} onClick={selectShown}>
					Select {rows().length}
				</button>
				<button class="fb-tool shp-pick-n" disabled={selected().size === 0} onClick={clearSelection}>Clear</button>
				<button
					class="fb-tool shp-pick-n"
					disabled={chosen().length === 0 || chosen().length > MAX_BATCH || svc.runState().kind === "running"}
					onClick={() => void svc.fitCaptures(chosen())}
				>
					Fit {chosen().length}
				</button>
				<span class="shp-target">
					<span class="shp-cap">Tool</span>
					<span class="shp-mono">T{svc.tool()}</span>
				</span>
				<button
					class="fb-tool shp-save"
					classList={{ "shp-arming": armed() !== null }}
					disabled={attributable() === null}
					onClick={save}
				>
					{saveLabel()}
				</button>
			</div>
			<p class="shp-batch-note" classList={{ "shp-warn-inline": svc.runState().kind === "failed" }}>
				<Show when={armed() !== null} fallback={batchReport()}>
					<>Confirm: write T{svc.tool()}&apos;s fingerprint to {RESULTS_PATH(svc.tool())}. Escape cancels.</>
				</Show>
			</p>
		</>
	);

	// The header's ⇅/⇄ toggle owns the choice; this only reads it. Vertical is
	// the two parts bare, which is the card as it was before #266. Horizontal
	// (Gabe, 2026-12-09) puts the graph, its facts and the verdict on the left
	// and the capture browser on the right.
	return (
		<Show when={props.ctx.orientation() === "horizontal"} fallback={<>{graphPart()}{listPart()}</>}>
			<div class="shp-decay-h">
				<div class="shp-decay-top">{graphPart()}</div>
				<div class="shp-decay-list">{listPart()}</div>
			</div>
		</Show>
	);
}

/* ------------------------------------------------------------------- 4. sweep */

/**
 * Speed x frequency x amplitude for one tool, built from captures the board
 * already holds.
 *
 * WHAT THE PICTURE IS FOR, since every choice on this card follows from it.
 * Two kinds of vibration show up in a moving machine and only one of them is
 * shapeable:
 *
 *  - FORCED vibration follows the speed. The motors' torque ripple peaks once
 *    per full step, so a move at `v` mm/s excites `v x fullStepsPerMm` Hz — a
 *    ridge that climbs across the plot as the rows get faster. No shaper can
 *    move it; current, microstepping and the mechanics can.
 *  - RINGING sits at one frequency whatever the speed, because a structure does
 *    not know how fast the carriage is going. It draws a vertical stripe, and
 *    it is the only thing `M593` cancels.
 *
 * The dashed locus the chart lays over the cells is exactly "where a peak would
 * be if it were forced", so a ridge lying along it is motor ripple and a stripe
 * crossing it is a mode. That line is drawn from `fullStepsPerMm`, which is why
 * this card refuses to build anything until the object model has told it what
 * that is (shaping/fullStep.ts): a plausible default would draw a confident
 * lie.
 *
 * THIS CARD IS A VIEW. It runs no motion — the machine-moving sweep belongs to
 * the Capture card and arrives with its own armed confirm — so it neither
 * offers the `sweep` step nor plans one. What it does is find the sweeps
 * ALREADY on the SD card: 184 of the 259 CSVs in `0:/sys/accelerometer` are
 * named `<prefix>_<axis>_<speed>.csv`, which is a set of the same move at
 * several speeds and therefore already a sweep. The board listing, the download
 * cache and the worker are the SAME ones the Decay card browses through — one
 * `rr_filelist` per connection between the two cards, and a capture downloaded
 * for one is not downloaded again for the other.
 *
 * Positional stability: the chart's box is reserved by the stage's own floor
 * rather than by what is in it, the tool row and the run row are declared
 * heights whether or not the card has scanned, the readout is one fixed line
 * that fills with em dashes before a sweep exists, and the status line is a
 * fixed two. So scanning, building, saving and switching tool move nothing.
 */
export function ShapingSweepBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const [pick, setPick] = createSignal<string>("");
	// `true`, not a tool number: the target is `svc.tool()`, read fresh at fire
	// time (tool-change-disarms, compose/services.ts) — same reasoning as
	// Decay's save bar, which carried the identical defect until GIT_90 round 3.
	const [armed, setArmed] = createArmed<true>();

	// The SAME accessor the card's status sentence is derived from
	// (shaping/sweepRun.ts `sweepSentence`), not a second reading of the store
	// that happens to be spelled the same way. The two cannot disagree because
	// there is only one of them.
	const sweep = (): SweepMatrix | null => svc.sweepHeld();

	/**
	 * The chosen family, resolved by ID against the current listing rather than
	 * held as an object: the listing is re-read by Rescan, and a captured object
	 * would go on naming files a later scan no longer has.
	 */
	const family = createMemo((): SweepFamily | null => svc.families().find(f => f.id === pick()) ?? null);

	/** The full-step rate for the axis the CHOSEN run drove — X until one is,
	 *  which is the right guess on this board: of its 84 speed families exactly
	 *  one (`baseline_y_Y`) is a Y run. */
	const step = createMemo((): FullStep => svc.fullStepFor(family()?.axis ?? "X"));

	/** Where the forced-vibration locus comes from, or the reason there is none.
	 *  One accessor over the union so the JSX reads a string and never narrows —
	 *  the two arms are a fact and a refusal, and both belong in the same slot
	 *  so neither changes the row's height. */
	const stepText = (): string => {
		const v = step();
		return v.known ? v.from : v.why;
	};

	/** Both fitted modes, marked on the frequency axis. Both rather than the
	 *  swept axis's alone: a `SweepMatrix` does not record which axis it is of,
	 *  so choosing one here would be a guess — and the labels say which is
	 *  which, so marking both costs nothing. */
	const markers = createMemo((): readonly SweepMarker[] => {
		const fp = fingerprintOf(svc.results());
		return fp === null ? [] : fingerprintMarkers([{ axis: "X", hz: fp.X?.f ?? null }, { axis: "Y", hz: fp.Y?.f ?? null }]);
	});

	const busy = (): boolean => {
		const k = svc.sweepState().kind;
		return k === "loading" || k === "computing" || k === "saving";
	};

	/** One line of facts, in fixed slots. Before a sweep exists every slot holds
	 *  the em dash, so the line is the same shape either way and the arrival of
	 *  a matrix moves nothing under it. */
	const readout = createMemo((): readonly [string, string, string] => {
		const m = sweep();
		if (m === null) return [NONE, NONE, NONE];
		const speeds = m.speeds.map(Number);
		const fs = m.fullStepHz.map(Number);
		return [
			`${speeds.length} speeds ${Math.min(...speeds)}-${Math.max(...speeds)} mm/s`,
			`0-${m.maxHz.toFixed(0)} Hz in ${m.freqs.length} bins`,
			`full-step ${Math.min(...fs).toFixed(0)}-${Math.max(...fs).toFixed(0)} Hz`,
		];
	});

	/** `armed()` is `true | null` — no tool-shaped value to wrap against the
	 *  "T0 is falsy" trap this card and Decay's save bar both used to have.
	 *  `svc.saveSweep()` reads `svc.tool()` itself; `svc.setTool` disarms this
	 *  slot on any tool change (tool-change-disarms, compose/services.ts). */
	const save = (): void => {
		if (armed() === null) {
			setArmed(true);
			return;
		}
		setArmed(null);
		void svc.saveSweep();
	};

	return (
		<>
			{/* Which tool this sweep is about — read, not picked, here. Until
			    GIT_90 fix round 1 this card carried its OWN chip row writing
			    `svc.setTool`, on the reasoning that the shared selection meant
			    "two cards cannot disagree", which is true but was not the whole
			    of what Gabe asked for — his words: "one picker for the entire
			    screen so everything implicitly uses the chosen tool." A second
			    control that reaches the same signal is still a second control,
			    and the shaping-status card's picker is now the ONLY one. This
			    stays a plain read of `svc.tool()`, never snapshotted, so it can
			    never disagree with whatever the picker last set. */}
			<div class="shp-sweep-bar">
				<span class="shp-cap">Tool</span>
				<span class="shp-mono">T{svc.tool()}</span>
				<span class="shp-sweep-step" classList={{ "shp-warn-inline": !step().known }} title={stepText()}>
					{stepText()}
				</span>
			</div>
			{/* The run to draw, and the two acts. Nothing here moves the machine. */}
			<div class="shp-sweep-bar">
				<span class="shp-cap">Run</span>
				<select
					class="filament-pick shp-family"
					aria-label="Speed sweep to draw"
					value={pick()}
					onChange={e => setPick(e.currentTarget.value)}
				>
					<option value="">{svc.families().length === 0 ? "— scan the card —" : "— choose —"}</option>
					<For each={svc.families()}>
						{f => <option value={f.id}>{f.id} · {f.members.length}</option>}
					</For>
				</select>
				<button
					class="fb-tool shp-pick-n"
					disabled={family() === null || busy() || !step().known}
					onClick={() => {
						const f = family();
						if (f !== null) void svc.buildSweep(f);
					}}
				>
					Build {family()?.members.length ?? 0}
				</button>
				{/* The listing is asked for on a GESTURE and never on a render: 259
				    entries is several `rr_filelist` pages against a server that
				    tolerates very few requests, and the Decay card's browser shares
				    the answer. */}
				<button
					class="fb-tool shp-rescan"
					disabled={svc.boardState() === "reading"}
					onClick={() => svc.refreshBoard()}
				>
					{svc.boardState() === "unread" ? "Scan" : "Rescan"}
				</button>
				<button
					class="fb-tool shp-save"
					classList={{ "shp-arming": armed() !== null }}
					disabled={sweep() === null || busy()}
					onClick={save}
				>
					{armed() === null ? `Save to T${svc.tool()}` : "Confirm"}
				</button>
			</div>
			{/* The stage declares the plot's box, so the chart never sizes the card
			    and the card never has to be resized when a matrix arrives. */}
			<div class="shp-sweep-stage">
				<SweepHeatmap matrix={sweep} markers={markers} />
			</div>
			<p class="shp-sweep-read">
				<span>{readout()[0]}</span>
				<span>{readout()[1]}</span>
				<span>{readout()[2]}</span>
			</p>
			{/* What this sweep cannot say, beside the numbers it can. The
			    coverage finding belongs HERE and not only on the status card:
			    the operator reading a black band is looking at this chart. */}
			<CardCaveat evidence={productsFor(svc.results(), svc.machineNow(), sp => cmd.inputShaping(sp as never)).sweep} />
			<p class="shp-sweep-note" classList={{ "shp-warn-inline": svc.sweepState().kind === "failed" }}>
				<Show when={armed() !== null} fallback={sweepStateText(svc.sweepState())}>
					<>Confirm: write T{svc.tool()}&apos;s results, this sweep included, to {RESULTS_PATH(svc.tool())}. Escape cancels.</>
				</Show>
			</p>
		</>
	);
}

/* -------------------------------------------------------------- 5. candidates */

/**
 * The ranked shapers. Residual is what the impulse model predicts is LEFT of
 * the ring; ±10 % is the same figure with the mode mistuned by a tenth, which
 * is the number that decides whether a shaper survives a tool change.
 *
 * Tapping a row SELECTS that spec, for the whole screen: the verify run uses
 * it and the Apply card writes it. The pressed row is the recommendation until
 * somebody taps another, and the Apply card says which of the two it is
 * looking at (compose/services.ts `selection`).
 */
export function ShapingCandidatesBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const candidates = (): readonly Candidate[] => svc.results().candidates;

	return (
		<Show
			when={candidates().length > 0}
			fallback={
				<p class="hint">
					Nothing ranked for T{svc.tool()}. Ranking scores every RRF shaper over a
					frequency grid against the measured fingerprint and orders them by the
					worst axis with the mode 10 % off — a knife-edge null is not a
					recommendation.
				</p>
			}
		>
			<div class="shp-scroll">
			<table class="shp-table shp-candidates">
				<colgroup>
					<col class="shp-c-shaper" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
					<col class="shp-c-num" />
				</colgroup>
				<thead>
					<tr>
						<th>Shaper</th>
						<th class="shp-num">F</th>
						<th class="shp-num">S</th>
						<th class="shp-num">X</th>
						<th class="shp-num">Y</th>
						<th class="shp-num">±10%</th>
						<th class="shp-num">ms</th>
					</tr>
				</thead>
				<tbody>
					<For each={candidates()}>
						{candidate => (
							<tr classList={{ "shp-on": svc.isSelected(candidate.spec) }}>
								<td>
									<button
										class="shp-pick shp-pick-wide"
										aria-pressed={svc.isSelected(candidate.spec)}
										onClick={() => svc.select(candidate.spec)}
									>
										{specName(candidate.spec)}
									</button>
								</td>
								<td class="shp-num">{specF(candidate.spec)}</td>
								<td class="shp-num">{specS(candidate.spec)}</td>
								<td class="shp-num">{pctOrNone(candidate.residual.X)}</td>
								<td class="shp-num">{pctOrNone(candidate.residual.Y)}</td>
								<td class="shp-num">{pct0(candidate.worstRobust)}</td>
								<td class="shp-num">{Math.round(candidate.durationS * 1000)}</td>
							</tr>
						)}
					</For>
				</tbody>
			</table>
			</div>
		</Show>
	);
}

/* ------------------------------------------------------------------ 6. custom */

/** H and T as M593 takes them, derived from an impulse train. */
function customSpecOf(imp: Impulses): Extract<ShaperSpec, { type: "custom" }> {
	return {
		type: "custom",
		H: Array.from(imp.A.subarray(0, imp.A.length - 1)),
		T: Array.from(imp.T.subarray(1)).map(seconds),
	};
}

/**
 * The two-mode custom shaper: ZV on X convolved with ZV on Y, which is the one
 * train that nulls both measured modes exactly. Read-only here — the editable
 * H/T form is task F2 — but the numbers and the M593 line are the real ones,
 * scored by the same engine that ranks the named shapers.
 */
export function ShapingCustomBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");

	/** null when either axis is unmeasured, or when the convolution does not
	 *  make a legal train — a card must not be able to throw its way off screen. */
	const composed = createMemo((): { candidate: Candidate; spec: Extract<ShaperSpec, { type: "custom" }> } | null => {
		const fp: Fingerprint | null = fingerprintOf(svc.results());
		if (fp === null || fp.X === null || fp.Y === null) return null;
		try {
			const spec = customSpecOf(convolve(zv(fp.X.f, fp.X.zeta), zv(fp.Y.f, fp.Y.zeta)));
			return { candidate: customCandidate(spec, fp), spec };
		} catch {
			return null;
		}
	});

	return (
		<Show
			when={composed()}
			fallback={
				<p class="hint">
					A two-mode custom shaper needs a fitted mode on BOTH axes. Measure T{svc.tool()}
					{" "}first; the composition is ZV on X convolved with ZV on Y, which nulls
					each mode at the cost of a longer train.
				</p>
			}
		>
			{made => (
				<>
					<table class="shp-table shp-impulses">
						<colgroup>
							<col class="shp-c-ix" />
							<col class="shp-c-num" />
							<col class="shp-c-num" />
						</colgroup>
						<thead>
							<tr><th>#</th><th class="shp-num">H</th><th class="shp-num">T ms</th></tr>
						</thead>
						<tbody>
							<For each={made().spec.H}>
								{(amplitude, index) => (
									<tr>
										<td class="shp-mono">{index() + 1}</td>
										<td class="shp-num">{amplitude.toFixed(4)}</td>
										<td class="shp-num">{(made().spec.T[index()]! * 1000).toFixed(2)}</td>
									</tr>
								)}
							</For>
						</tbody>
					</table>
					<dl class="shp-facts">
						<div class="shp-fact">
							<dt>Residual</dt>
							<dd class="shp-mono">
								X {pctOrNone(made().candidate.residual.X)} · Y {pctOrNone(made().candidate.residual.Y)}
								{" "}· ±10% {pct0(made().candidate.worstRobust)}
							</dd>
						</div>
						<div class="shp-fact">
							<dt>Duration</dt>
							<dd class="shp-mono">{ms0(made().candidate.durationS)}</dd>
						</div>
					</dl>
					<p class="shp-line">{shaperLine(made().spec)}</p>
				</>
			)}
		</Show>
	);
}

/* ------------------------------------------------------------------ 7. verify */

/**
 * What the machine actually did with each shaper on. `measured` is the
 * post-shaping peak as a fraction of the baseline peak per axis — 0 % means
 * the ring is gone — and it is derived from two fingerprints by
 * `verifyAnalysis`, never asserted (shaping/store.ts `verified-is-a-type`).
 */
export function ShapingVerifyBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const verified = (): readonly VerifiedCandidate[] => svc.results().verified;

	return (
		<Show
			when={verified().length > 0}
			fallback={
				<p class="hint">
					Nothing verified for T{svc.tool()}. A verify run re-measures the ring with
					the shaper switched on: the impulse model cannot see a shaper that excites
					a mode of its own, and one of them does.
				</p>
			}
		>
			<ul class="shp-verified">
				<For each={verified()}>
					{v => (
						<li class="shp-verify">
							<p class="shp-verify-head">
								<span class="shp-mono">{specName(v.spec)} F{specF(v.spec)} S{specS(v.spec)}</span>
								<span class="shp-measured">
									X {pctOrNone(v.measured.X)} · Y {pctOrNone(v.measured.Y)} of baseline
								</span>
							</p>
							<ul class="shp-notes">
								<Artefacts artefacts={v.artefacts} unjudged={v.unjudged} />
							</ul>
						</li>
					)}
				</For>
			</ul>
		</Show>
	);
}

/* ------------------------------------------------------------------- 8. apply */

/**
 * The card that puts the line on the machine.
 *
 * It does NOT decide which line. `svc.selection()` is that decision, made once
 * for the screen (compose/services.ts, shaping/selection.ts) and read here and
 * by the verify run alike — the ordering that used to live in this file as a
 * private `recommendation()` is now the DEFAULT selection, in
 * shaping/selection.ts, unchanged. Deciding again here is what let this card
 * offer row 1 while the operator had tapped row 3 and the verify run had gone
 * and measured it.
 */
export function ShapingApplyBody(props: { ctx: CardCtx }) {
	const svc = props.ctx.service("shaping");
	const [copied, setCopied] = createSignal(false);
	const [armed, setArmed] = createArmed<ApplyHow>();
	const pick = (): Selection | null => svc.selection();

	const copy = async (line: string): Promise<void> => {
		setCopied(await copyText(line));
	};

	/**
	 * Both acts through ONE route: first press arms, second press does it.
	 *
	 * The two are never armed at once — `createArmed` holds a single value, so
	 * arming Write disarms Send. An operator who armed one, changed their mind
	 * and pressed the other would otherwise be one keystroke from installing a
	 * shaper they had decided against.
	 */
	const act = (how: ApplyHow): void => {
		const made = pick();
		if (made === null) return;
		if (armed() !== how) {
			setArmed(how);
			return;
		}
		setArmed(null);
		void svc.applyShaper(svc.tool(), made.spec, how);
	};

	// The status card's step list does not install anything itself: it calls
	// this handler, which ARMS the persistent act. Two presses either way, and
	// the second is on the card showing the line about to be written.
	svc.offer("apply", () => {
		if (pick() !== null) setArmed("macro");
	});

	const intent = createMemo((): ApplyIntent | null => {
		const how = armed();
		const made = pick();
		return how === null || made === null ? null : { how, tool: svc.tool(), spec: made.spec };
	});

	const busy = (): boolean => svc.applyState().kind === "working";

	return (
		<>
			<dl class="shp-facts">
				<div class="shp-fact">
					<dt>Tool</dt>
					<dd class="shp-mono">T{svc.tool()} · {toolMacroPath(svc.tool())}</dd>
				</div>
				{/* Where the line came from, in the operator's own terms: the
				    machine's advice measured, the machine's advice predicted, or
				    their own tap. The third exists so departing from the
				    recommendation reads as a decision somebody made rather than
				    as what the screen worked out. */}
				<div class="shp-fact">
					<dt>Basis</dt>
					<dd>
						<Show when={pick()} fallback={<span class="shp-nil">{NONE}</span>}>
							{made => (
								<Switch>
									<Match when={made().basis === "verified"}>
										<span class="shp-ok-inline">measured on the machine, no new peaks</span>
									</Match>
									<Match when={made().basis === "predicted"}>
										<span class="shp-warn-inline">predicted only — not yet measured on the machine</span>
									</Match>
									<Match when={made().basis === "override"}>
										<Show
											when={made().verified !== null}
											fallback={<span class="shp-warn-inline">your pick — predicted only, not measured on the machine</span>}
										>
											<span class="shp-ok-inline">your pick — measured on the machine</span>
										</Show>
									</Match>
								</Switch>
							)}
						</Show>
					</dd>
				</div>
				{/* The best evidence that exists FOR THE SELECTED SPEC, which is
				    the verify run's own numbers wherever one has been run — a
				    tapped spec that was verified is described by what the machine
				    did with it, never by what the model predicted it would do. */}
				<div class="shp-fact">
					<dt>Result</dt>
					<dd class="shp-mono">
						<Show when={pick()} fallback={<span class="shp-nil">{NONE}</span>}>
							{made => (
								<Switch fallback={<span class="shp-nil">{NONE}</span>}>
									<Match when={made().verified}>
										{v => (
											<>X {pctOrNone(v().measured.X)} · Y {pctOrNone(v().measured.Y)} of baseline, measured</>
										)}
									</Match>
									<Match when={made().candidate}>
										{c => (
											<>X {pctOrNone(c().residual.X)} · Y {pctOrNone(c().residual.Y)} · ±10% {pct0(c().worstRobust)}, predicted</>
										)}
									</Match>
								</Switch>
							)}
						</Show>
					</dd>
				</div>
			</dl>
			<Show
				when={pick()}
				fallback={<p class="hint">Nothing to apply for T{svc.tool()} until a shaper has been ranked or verified.</p>}
			>
				{made => (
					<>
						<p class="shp-line">{shaperLine(made().spec)}</p>
						{/* Three acts, in increasing consequence left to right:
						    copy it somewhere else, put it on the machine until
						    the next reset, or make it this tool's own. The order
						    is the sentence the operator reads. */}
						<div class="shp-actions">
							<button class="fb-tool" disabled={busy()} onClick={() => void copy(shaperLine(made().spec))}>Copy</button>
							<button
								class="fb-tool"
								classList={{ "shp-arming": armed() === "send" }}
								disabled={busy()}
								onClick={() => act("send")}
							>
								{armed() === "send" ? "Confirm" : "Send now"}
							</button>
							<button
								class="fb-tool"
								classList={{ "shp-arming": armed() === "macro" }}
								disabled={busy()}
								onClick={() => act("macro")}
							>
								{armed() === "macro" ? "Confirm" : `Write tpost${svc.tool()}.g`}
							</button>
							<span class="shp-copied" aria-live="polite">{copied() ? "copied" : ""}</span>
						</div>
					</>
				)}
			</Show>
			{/* One fixed slot for what is about to happen, what happened, or
			    why it did not. Present in every state so arming moves nothing. */}
			<p class="shp-apply-note" classList={{ "shp-warn-inline": svc.applyState().kind === "failed" }}>
				<Show when={intent()} fallback={applyStateText(svc.applyState()) || NONE}>
					{i => armedApplyText(i())}
				</Show>
			</p>
		</>
	);
}
