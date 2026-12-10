/**
 * The Shaping Lab's service, on the far side of the dynamic boundary.
 *
 * IT USED TO LIVE IN compose/services.ts, and that was the defect (#126). The
 * service registry is reached on every cold load — `main.tsx` -> `App.tsx` ->
 * `Shell.tsx` -> `ComposedScreen.tsx` -> `compose/services.ts` — so a factory
 * written there imports its dependencies at module scope on the critical path,
 * whatever screen the operator is actually on. `cards/ShapingCards.tsx` has
 * been correctly lazy the whole time; the SERVICE defeated it behind its back.
 * Measured on `uat` b169582: 23 modules of `src/shaping/**`, 189,970 source
 * bytes, 21,635 B minified, on every board load of a screen that tunes a
 * machine rather than runs one — and 4.7x the amount by which that tree
 * exceeded the eager budget and could not be deployed at all.
 *
 * This is the SECOND time the same shape has been fixed. The first
 * (2026-08-24) moved the `products` memo off this service and removed one
 * tendril; `shaping/selection.ts` (GIT_108) and `shaping/preconditions.ts`
 * (GIT_51) grew back onto it because nothing stood between the eager registry
 * and this subsystem. Something does now: the eager import graph is walked in
 * `test/lazy-bundle.test.ts`, and a `shaping/**` module reaching it fails the
 * suite by name.
 *
 * HOW IT IS REACHED. `cards/ShapingCards.tsx` re-exports `shapingService`, so
 * this module lands in the Lab's ONE chunk rather than a second one the board
 * would have to serve separately, and `compose/cards.tsx`'s `loadShapingLab`
 * hands the export to `provideShapingService` after awaiting that chunk and
 * before returning a component to Solid. So the factory is registered before
 * any body can render, and therefore before any body can call
 * `ctx.service("shaping")` — the ordering is a property of the loader rather
 * than something a call site has to get right, and a dropped re-export is a
 * compile error rather than a screen that throws.
 *
 * WHAT IS NOT HERE: the accelerometer's four members. `shaping/accelService.ts`
 * carries those, because the EAGER Settings card uses them too and reaching
 * them through this service is what dragged the Lab onto the critical path in
 * the first place. Both sides take the same pool entry, so there is still one
 * instance per screen.
 *
 * Nothing about WHAT the service does changed when it moved.
 */
import { createEffect, createMemo, onCleanup, untrack } from "solid-js";
import { createShapingStore, verifyAnalysis } from "../shaping/store.ts";
import { type CaptureRecord, fingerprintOf, RESULTS_PATH, type ToolResults } from "../shaping/results.ts";
import { Preconditions, type Refusal, travelAcceleration } from "../shaping/preconditions.ts";
import type { Conditions, MachineNow, Provenance } from "../shaping/evidence/evidence.ts";
import { type MacroRead, macroReadOf, type ShapingNoteWrite, shapingNoteWrite, toolMacroPath, writeShaping } from "../shaping/toolMacro.ts";
import type { ShapingStep } from "../shaping/steps.ts";
import { candidateFor, shortlist } from "../shaping/engine/rank.ts";
import { type Selection, selectionOf, specKey, type SpecKey } from "../shaping/selection.ts";
import { useEngine } from "../shaping/useEngine.ts";
import { ACCEL_DIR, type BoardListingState, boardRef, byNewest, captureLiveness, captureNameParts, type CaptureRef, createCaptureLoader, type ImportedCapture, importedCount, importRef, isCaptureFile, type Liveness, MAX_BATCH, MAX_SWEEP, speedFamilies, type SweepFamily } from "../shaping/captures.ts";
import type { AccelResolution } from "../shaping/accelPresence.ts";
import { accelResolutionFor } from "./accelService.ts";
import { disarmAll } from "../control/armed.ts";
import { abandonRun, abortMachine, type AbortState, SendStop } from "../control/machineAbort.ts";
import { type FileListEntry, FileNotFoundError } from "@dwc-ng/connector";
import { aggregate, type Axis, type Fingerprint, type Mode, type NoFit } from "../shaping/engine/fit.ts";
import { type FullStep, fullStepPerMm } from "../shaping/fullStep.ts";
import { mmPerS, seconds } from "../shaping/engine/units.ts";
import type { SweepMatrix } from "../shaping/engine/sweep.ts";
import type { ApplyState } from "../shaping/applyRun.ts";
import type { ShaperSpec } from "../shaping/engine/shapers.ts";
import { cmd } from "../control/commands.ts";
import { sweepSentence, type SweepPhase, type SweepState } from "../shaping/sweepRun.ts";
import { motionBusy, type MotionState, stoppedShort } from "../shaping/motionRun.ts";
import { resetScreen } from "../shaping/screenReset.ts";
import { latestRead } from "../util/latestRead.ts";
import { type Lease, Session } from "../util/epoch.ts";
import { createFitCache } from "../shaping/fitCache.ts";
import type { ServiceBaseCtx } from "./services.ts";


/**
 * Whether a fitted batch may be written against a tool — carrying the records
 * ONLY when it may.
 *
 * The two questions the old `origin === "board"` gate confused, separated.
 * ANY capture can supply bytes: a board file and a tool's own capture name the
 * same file in `0:/sys/accelerometer` and download identically, and an
 * imported CSV is already in memory. So anything on the card can be ticked and
 * fitted, which is what makes re-fitting a tool's stored captures possible at
 * all after the estimator changes (#33).
 *
 * ATTRIBUTION is the other question, and it is a real distinction rather than
 * a leftover: an imported CSV may be from another machine or another day, so
 * recording it as this tool's measurement would make the next fingerprint a
 * mixture of two machines. The records — the only thing `store.setMeasurement`
 * can be given — exist solely in the `machine` arm, so the writer cannot be
 * reached with imported data without the compiler objecting first.
 */
export type BatchAttribution =
	| {
			readonly kind: "machine";
			readonly records: readonly CaptureRecord[];
			/**
			 * Where these records came from, minted at the source and carried
			 * rather than reconstructed at the save.
			 *
			 * It sits in the `machine` arm beside the records for the same
			 * reason the records do: `store.setMeasurement` takes a
			 * `Measurement`, whose provenance is a required field, so the only
			 * way to reach the writer is to have been handed one — and the only
			 * two places that mint one are the batch fit (which knows the
			 * operator ticked a list, so `assembled`) and the run (which knows
			 * the acceleration and the shaper it planned with, so `measured`).
			 * A third opinion formed at the save would be exactly the "second
			 * producer of a fact the run already had" that #57's design
			 * constraint forbids.
			 */
			readonly provenance: Provenance;
	  }
	| { readonly kind: "imported"; readonly why: string };

/**
 * A batch fingerprint run, as one value.
 *
 * A union rather than a bag of flags: "running and also saved", "fitted with no
 * fingerprint", and "saved against no tool" are states this screen must not be
 * able to reach, and the surest way to keep them unreachable is for them to
 * have no spelling. `contributed` travels WITH the fingerprint for the same
 * reason — "11 of 12" is not decoration, it is the difference between a
 * complete measurement and a partial one, and a reader who has the numbers
 * without the count cannot tell which they are holding.
 */
/**
 * What a fitted batch IS, and therefore what it may become.
 *
 * The most dangerous conflation this screen could make, made unrepresentable.
 * A verify run measures the machine WITH a shaper installed, so its fingerprint
 * is the SUPPRESSED machine — the very thing #53 shows is silent and
 * self-reinforcing when it is mistaken for a baseline. Before this existed,
 * `BatchState.fitted` carried a fingerprint and no record of which run produced
 * it, so `saveMeasurement` would have written a shaped fingerprint over the
 * tool's baseline without a word.
 *
 * The verify arm carries the baseline it is to be compared against and the spec
 * that was installed, because `verifyAnalysis` needs exactly those two and a
 * caller that had to go and find them could find the wrong ones.
 *
 * @invariant a-shaped-fingerprint-cannot-become-a-baseline
 * @rung 8  illegal state unrepresentable — `saveMeasurement` narrows on
 *          `purpose.kind === "baseline"` and `saveVerified` on `"verify"`.
 *          Neither writer can be reached with the other's fingerprint, because
 *          the payload each needs exists only in its own arm: the verify arm is
 *          the only place a baseline-to-compare-against is spelled, and the
 *          baseline arm is the only thing `setMeasurement` will take
 * @why a baseline measured through a shaper ranks against modes that are not
 *      there, applies, and re-measures — nothing downstream can detect it and
 *      the output looks clean
 */
export type BatchPurpose =
	| { readonly kind: "baseline" }
	| {
		readonly kind: "verify";
		/** The shaper that was installed while these captures were taken. */
		readonly spec: ShaperSpec;
		/** The unshaped fingerprint this run is to be measured against. */
		readonly baseline: Fingerprint;
	};

export type BatchState =
	| { readonly kind: "idle" }
	| { readonly kind: "running"; readonly done: number; readonly total: number; readonly file: string }
	| {
		readonly kind: "fitted";
		readonly fingerprint: Fingerprint;
		/** What this batch is, and therefore which writer can take it. */
		readonly purpose: BatchPurpose;
		readonly attribution: BatchAttribution;
		readonly contributed: number;
		readonly total: number;
	}
	| { readonly kind: "saving"; readonly tool: number }
	| { readonly kind: "saved"; readonly tool: number; readonly contributed: number; readonly total: number }
	| { readonly kind: "failed"; readonly why: string };

/**
 * How much of the ranking is kept.
 *
 * `rank` scores a grid — six shaper types over a frequency sweep at four
 * damping values — and hands back every point of it sorted, which for the
 * prototype's fingerprint is 2712 candidates. All of them would be kept twice
 * over: as table rows on a card the operator scrolls, and as spec objects in
 * the results file uploaded to the SD card, on a board whose HTTP server this
 * project exists to be gentle with.
 *
 * Erring small on purpose. Too few is recoverable — re-rank with different
 * options, or describe the shaper you wanted on the Custom card — while too
 * many costs a six-figure DOM and a six-figure upload every time. Forty is five
 * screenfuls of the candidates table and a few KB on the card.
 */
const RANKED_KEPT = 40;

/**
 * The Shaping screen's shared state: the per-tool results store plus the three
 * selections its eight cards navigate by.
 *
 * All eight cards are views of one measurement session, so which TOOL is being
 * tuned is the single most load-bearing piece of state on the screen — the
 * status card picks it, and the other seven are entirely about it. A per-card
 * signal would let the candidates table rank T0's fingerprint while the apply
 * card offered to write T2's macro, each internally consistent and jointly
 * wrong. One service, one answer.
 *
 * The results themselves come off the SD card through the store's single
 * reader (shaping/store.ts `results-persist-through-one-writer`), loaded for
 * every tool the machine reports rather than only the selected one — even
 * though the status card's own table now shows just the one row `tool()`
 * names (GitHub #90; the all-tools table this paragraph used to justify is
 * gone). The reason to keep loading all of them is the PICKER, not the
 * table: it is one click, on the status card, and every one of the other
 * seven cards is `tool()` alone — a switch that then had to wait on a
 * download would put a fetch, and a fetch's own failure mode, on the single
 * gesture this screen exists to make cheap. Paying for every tool once, up
 * front, is what lets the picker cost nothing per click; `loaded` below is
 * what keeps that a once-per-tool-per-connection cost rather than a repeat
 * of it.
 *
 * Loading is gated on the connection being READY, for the same reason the
 * height map is: mounting races rr_connect, and a download sent before the
 * session exists comes back 401. `loaded` makes it once-per-tool-per-connection
 * so a poll that reshapes the tools array cannot re-fetch the lot.
 */
export function shapingService(base: ServiceBaseCtx) {
	const store = createShapingStore(base.connector);
	/**
	 * Which generation of this screen a write belongs to (util/epoch.ts).
	 *
	 * Two epochs, one mechanism. `screen` is the session's own epoch, advanced
	 * by RESET (`session.restart`) and by nothing else. `runs` is its child,
	 * advanced when a run takes the motion slot — so a newer run supersedes the
	 * last run's late writes, and a RESET supersedes everything, runs included.
	 *
	 * `session` is also where every signal of this service is made
	 * (util/epoch.ts `Session`): `session.signal` for state a RESET puts back
	 * to how a fresh load starts it, `session.kept` for the few that outlive a
	 * RESET on purpose. This file does not import Solid's own signal or store
	 * factory at all (test/shaping-reset.test.ts), so a new piece of state
	 * cannot be added without saying which of the two it is
	 * (shaping/screenReset.ts `reset-leaves-a-fresh-screen`).
	 *
	 * @invariant a-superseded-write-lands-nowhere
	 * @rung 6  choke-point — every piece of session state RESET clears (the
	 *          run, abort, apply, rank and problem state, the batch and sweep
	 *          phases, and since #278 the tool, the picks, the imports, the
	 *          board listing and the remembered fits) is a
	 *          `session.signal`: its plain setter is never returned, so the
	 *          only way to write one is with a `Lease`, and a lease taken
	 *          before a RESET (or, for a run, before a newer run) writes
	 *          nothing. An asynchronous flow takes ONE
	 *          lease when it starts (`screen.task`) and awaits through
	 *          `lease.hold`, which ends the flow at the first step that
	 *          finishes after it was superseded — so it also sends and stores
	 *          nothing further. The flows that change the board are the one
	 *          exception, and it is deliberate: see
	 *          `a-board-effect-is-always-recorded`. test/shaping-supersede.test.ts holds a send or
	 *          an upload open across a RESET and across a new run, lets it
	 *          finish, and reads the state
	 * @why the work in flight cannot be taken back — a code on the wire, a fit
	 *      in the worker, an upload. Before this an apply that finished after a
	 *      RESET wrote `done` over the reset screen, and an aborted run's fit
	 *      could replace the batch of the run started after it
	 * @debt a flow that asked for a FRESH lease after an `await` would write as
	 *       if it were new — a bypass route, which is what rung 6 fails to.
	 *       Promote to 7 by making `Epoch.lease` private to `task` and to the
	 *       synchronous `act`, so a lease cannot be taken mid-flow
	 */
	const session = new Session();
	const screen = session.epoch;
	const runs = screen.child();
	/** For a write made in the same tick as the gesture that caused it. */
	const now = (): Lease => screen.lease();
	const [tool, setToolNow] = session.signal(0);
	/**
	 * The spec the operator tapped, held as the spec's KEY rather than a row
	 * index, and `null` while nobody has tapped anything.
	 *
	 * A key, because the default selection is `recommendation()`'s answer and
	 * that answer can be a verified spec the ranking never produced — no index
	 * into `candidates` names it. A key also survives a re-rank meaning what it
	 * said: an index would move onto whatever row happened to land in that
	 * position. What the key resolves to is `selection` below, which is the one
	 * value every acting card reads (shaping/selection.ts).
	 */
	const [specPick, setSpecPick] = session.signal<SpecKey | null>(null);

	/**
	 * Which capture the Decay card is drawing, held as the source's KEY rather
	 * than a row index.
	 *
	 * A key, because the list it points into has two halves — the captures the
	 * results file records and the CSVs the operator imported this session —
	 * and an index into the concatenation of those two moves onto a different
	 * capture the moment either half grows. `null` is "nothing picked", which
	 * is the state the card opens in and the state a tool change returns it to.
	 */
	const [capturePick, setCapturePickNow] = session.signal<string | null>(null);
	const setCapturePick = (key: string | null): void => { setCapturePickNow(now(), key); };

	/**
	 * CSVs the operator brought in from their own computer this session.
	 *
	 * Deliberately NOT written to the results file. An imported capture is not
	 * a measurement of this tool — it is a file, possibly from another machine
	 * or another day, that the operator wants to look at — and recording it as
	 * this tool's data would make the next fingerprint a mixture of the two.
	 * They live for as long as the screen does and no longer.
	 */
	const [imports, setImports] = session.signal<readonly ImportedCapture[]>([]);
	let importSeq = 0;

	/**
	 * Take one CSV in and put it, fitted, in the list.
	 *
	 * The row appears BEFORE the engine has an answer, with its fit null, so a
	 * dozen files dropped at once land as a dozen rows that fill in — rather
	 * than as nothing at all until the last one is done. The engine call is the
	 * ordinary one every other capture goes through: `parseCapture` →
	 * `detectStop` → `fitDecay` in the worker, never a shortcut, so the numbers
	 * on an imported row are the numbers this UI computed and no one else's.
	 *
	 * A file the parser refuses is not dropped from the list. It keeps its row
	 * and carries the engine's own reason (`worker.ts describe`), because
	 * "nothing appeared" and "this file has overflows in it" are the two
	 * outcomes an operator most needs told apart.
	 *
	 * Two calls, not one: `beginImport()` when the operator picks the files,
	 * and what it returns once per file as each is read. It answers null for a
	 * file that arrives after a RESET.
	 */
	const beginImport = (): ((file: string, text: string) => string | null) => {
		// The lease is taken with the GESTURE, before the browser has read a
		// byte of the file. A file picked before a RESET and read after it
		// belongs to the screen that is gone, and is not imported.
		const lease = now();
		return (file, text) => {
			if (!lease.live) return null;
			const ref = importRef(importSeq++, file, text);
			const parts = captureNameParts(file);
			setImports(lease, [...imports(), { ref, axis: parts.axis, dir: parts.dir, rep: parts.rep, fit: null, problem: "" }]);
			// The row is replaced rather than patched in place: `ImportedCapture` is
			// readonly through and through, so the only way to change one is to make
			// another, and a half-updated row cannot exist.
			const settle = (change: Partial<ImportedCapture>): void => {
				setImports(lease, imports().map(c => (c.ref.key === ref.key ? { ...c, ...change } : c)));
			};
			void (async () => {
				try {
					settle({ fit: (await useEngine().fit(text, parts.axis)).fit });
				} catch (err) {
					settle({ problem: err instanceof Error ? err.message : String(err) });
				}
			})();
			return ref.key;
		};
	};
	const loader = createCaptureLoader(base.connector);

	/**
	 * What the board's capture directory holds — listed ONCE per connection.
	 *
	 * Gabe's machine has 276 CSVs in `0:/sys/accelerometer`, 9.4 MB of them,
	 * and until there is a results file naming some of them the card has no
	 * other way to reach any of them. So the directory itself is the index.
	 *
	 * Listed lazily and cached: `rr_filelist` pages, so 276 entries is several
	 * requests against a server that tolerates very few, and re-listing on
	 * every render of a card the operator is scrolling would be the worst thing
	 * this screen could do to the board. `refreshBoard` is the one way to ask
	 * again, and a fresh connection clears it because the SD card may not be
	 * the same one.
	 */
	const [board, setBoard] = session.signal<readonly FileListEntry[]>([]);
	const [boardState, setBoardState] = session.signal<BoardListingState>("unread");
	const [boardError, setBoardError] = session.signal("");
	let boardWanted = false;
	// A fresh load has asked for no listing, so neither has a reset screen: the
	// next card that wants one asks the board again (#278).
	session.held(() => { boardWanted = false; });

	/** The listing as a set of names, rebuilt once per listing rather than once
	 *  per row asked about — the Decay card asks 259 times per render. */
	const boardNames = createMemo((): ReadonlySet<string> => new Set(board().map(entry => entry.name)));

	/**
	 * Whether a capture reference still has a file behind it.
	 *
	 * HERE, beside the listing it is a reading of, and not in a card. Two cards
	 * browse this directory (Decay and Sweep) off one `rr_filelist`, so an
	 * existence check written in either of them would be the second answer to a
	 * question that has one — and the one in the other card would go on saying
	 * something else. The card cannot compute it differently because it is not
	 * given the listing to compute it from; it is given the answer.
	 */
	const liveness = (ref: CaptureRef): Liveness => captureLiveness(ref, boardState(), boardNames());

	const readBoard = (): void => {
		if (boardState() === "reading") return;
		// One lease for the whole read: a listing that answers after a RESET
		// is about a screen that is gone, and writes nothing.
		const lease = now();
		setBoardState(lease, "reading");
		setBoardError(lease, "");
		void (async () => {
			try {
				const entries = await base.connector.list(ACCEL_DIR);
				setBoard(lease, byNewest(entries.filter(isCaptureFile)));
				setBoardState(lease, "read");
			} catch (err) {
				// A directory that does not exist is the ordinary state of a
				// machine that has never run a capture, and it is not the same
				// news as a transfer that failed — but the connector cannot tell
				// them apart here, so the message says what was attempted.
				setBoardError(lease, `could not list ${ACCEL_DIR}: ${err instanceof Error ? err.message : String(err)}`);
				setBoardState(lease, "failed");
			}
		})();
	};

	/** Ask for the listing if nobody has yet. Idempotent: the card calls this
	 *  when the operator switches to the board source, not on every render. */
	const wantBoard = (): void => {
		if (boardWanted) return;
		boardWanted = true;
		readBoard();
	};

	const refreshBoard = (): void => {
		boardWanted = true;
		readBoard();
	};

	// A new connection may be a different machine, or the same one with a
	// different card in it. Neither can inherit the old listing.
	createEffect(() => {
		if (base.connected()) return;
		boardWanted = false;
		setBoard(now(), []);
		setBoardState(now(), "unread");
		setBoardError(now(), "");
	});

	/**
	 * Every capture this session has fitted, by CaptureRef key — a browser
	 * that remembers what it has looked at.
	 *
	 * A fit is a PURE FUNCTION of a file's bytes: `parseCapture` → `detectStop`
	 * → `fitDecay`, with no clock, no machine state and no tool in it. Two runs
	 * over the same file cannot disagree, so there is no correctness reason ever
	 * to discard one — and every discarded fit costs a download out of an
	 * embedded HTTP server plus an FFT.
	 *
	 * It is deliberately NOT `runState`. That one is the CURRENT batch's
	 * progress and summary, and it is right for `clearRun` to drop it when the
	 * selection changes: "fitted 12 of 12" beside a different set of ticks is a
	 * stale claim. The numbers themselves are not a claim about the selection,
	 * so they stay. Reported by Gabe, 2026-08-23: fit the twelve `ring1_`
	 * captures, click the `ring1_v_` chip, and every fit was gone.
	 *
	 * Not written to the card, and not keyed by tool. A cached fit is not a
	 * measurement anybody asked to keep — the results file is where a
	 * measurement is kept, deliberately and against a named tool — and a file's
	 * ring-down does not depend on which head the screen is looking at.
	 *
	 * Unbounded on purpose: the whole directory is 276 files and a fit is five
	 * numbers, so the cap would cost more thought than the memory it saved.
	 */
	const [fits, setFits] = session.signal<ReadonlyMap<string, Mode | NoFit>>(new Map());
	const fitCache = createFitCache(next => { setFits(now(), next); });
	/**
	 * Let go of what this screen has read out of capture files: the downloaded
	 * bytes and the fits taken from them. ONE statement for both, because they
	 * are one fact held twice — a fit is a function of those bytes — and a
	 * caller that dropped only one would show a fit beside bytes it no longer
	 * matches. Two gestures call it: Reload ("the card is not what I last
	 * read") and RESET, where a fit beside a row is on the screen and a fresh
	 * load shows none, and a capture re-run under the same name must not be
	 * redrawn from the old bytes (#278). It sends nothing: the next pick
	 * downloads.
	 */
	const forgetCaptures = (): void => {
		loader.forget();
		fitCache.forget();
	};
	session.held(forgetCaptures);
	// Unsaved results go with the session: what the card's files said stays.
	session.held(() => { store.discardUnsaved(); });

	const whyOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

	const [runState, setRunState] = session.signal<BatchState>({ kind: "idle" });

	/**
	 * Fit a set of captures and aggregate them into a fingerprint, WITHOUT
	 * writing anything.
	 *
	 * Two phases on purpose. This one is the measurement: every capture reaches
	 * the engine through the same cached loader the chart uses and the same
	 * worker call (`parseCapture` → `detectStop` → `fitDecay`), so every
	 * number in the result is one this UI computed from those bytes. The second
	 * phase — writing it against a tool — is a separate, armed act, because
	 * attributing a measurement to the wrong head is the mistake a toolchanger
	 * makes easily and cannot see afterwards.
	 *
	 * Takes REFS rather than file names, which is what lets it fit anything the
	 * card can show: a tool's own recorded captures (the only way to re-fit a
	 * stale `tool<N>.json` after an estimator change, #33) and an imported CSV
	 * as readily as a board file. What an import cannot do is be SAVED against
	 * a tool, and `attribution` below is where that is settled.
	 *
	 * A file that does not fit still gets a CaptureRecord, carrying its NoFit.
	 * `aggregate` takes the median of the fits that succeeded, so a rejected
	 * capture is excluded from the numbers and still present in the file — and
	 * `contributed` says how many of how many, which is the figure that keeps a
	 * partial aggregate from reading as a complete one.
	 */
	const fitCaptures = (refs: readonly CaptureRef[], purpose: BatchPurpose = { kind: "baseline" }): Promise<void> => screen.task(async lease => {
		if (refs.length === 0 || runState().kind === "running") return;
		// The cap lives HERE rather than on the button, so the one route that
		// downloads a batch is the one that refuses an unreasonable one. A
		// disabled button is a suggestion; this is the thing that would issue
		// the requests.
		if (refs.length > MAX_BATCH) {
			setRunState(lease, { kind: "failed", why: `${refs.length} captures is more than one measurement run — filter to at most ${MAX_BATCH} before fitting.` });
			return;
		}
		const records: CaptureRecord[] = [];
		for (const [index, ref] of refs.entries()) {
			setRunState(lease, { kind: "running", done: index, total: refs.length, file: ref.file });
			const parts = captureNameParts(ref.file);
			try {
				// One route whatever the origin: the cached loader answers a board
				// file with a download and an import from the bytes it already
				// holds, so this loop cannot care which it was handed.
				const result = await lease.hold(useEngine().fit(await lease.hold(loader.text(ref)), parts.axis));
				records.push({ file: ref.file, axis: parts.axis, dir: parts.dir, rep: parts.rep, fit: result.fit, tStop: result.tStop });
				// Remembered as it lands rather than at the end, so a batch that
				// fails on its ninth file keeps the eight it already paid for. By
				// the ref's KEY, which is what the rows are identified by — two
				// imports can share a file name and neither is the board's file.
				fitCache.remember(ref.key, result.fit);
			} catch (err) {
				setRunState(lease, { kind: "failed", why: `${ref.file}: ${err instanceof Error ? err.message : String(err)}` });
				return;
			}
		}
		const fingerprint = aggregate(records.map(r => ({ axis: r.axis, fit: r.fit })));
		const imported = importedCount(refs);
		setRunState(lease, {
			kind: "fitted",
			fingerprint,
			purpose,
			// The records travel only when the batch is this machine's own. An
			// imported CSV is a file the operator brought, not a capture of this
			// tool, so there is nothing here for `saveMeasurement` to write.
			attribution: imported === 0
				? {
					kind: "machine",
					records,
					// ASSEMBLED, not measured, and this is #57's requirement 2
					// in the one line that decides it. These files were ticked
					// off the card: their names say axis and direction and
					// nothing else, and this UI has no idea what tool was
					// mounted, what shaper was live or what the machine's
					// acceleration was when M956 wrote them. Re-deriving any of
					// that from the names is what the ticket rules out. So the
					// fingerprint stays usable — `assembled` is unattributable,
					// which arms a control, never disables one — and stops
					// looking identical to one a run produced.
					provenance: { kind: "assembled", n: records.length },
				}
				: {
					kind: "imported",
					why: `${imported === 1 ? "One capture was" : `${imported} captures were`} imported from this computer, so this fit cannot be written to a tool — a tool's results file records that machine's own captures.`,
				},
			contributed: fingerprint.n.X + fingerprint.n.Y,
			total: records.length,
		});
	});

	/**
	 * Write a fitted batch against a tool. The tool is an ARGUMENT rather than
	 * read off `svc.tool()` in here — API shape, not a safety guard. Until
	 * Gabe's ruling 5 (2026-08-26, "filter it too") this mattered for safety
	 * too: the Decay card's save bar chose its attribution tool independently
	 * of `svc.tool()`, so taking an explicit argument was what let a call site
	 * pass the batch's OWN target instead of whatever the screen happened to
	 * be showing. Ruling 5 removed that independence — every caller (Capture's
	 * and Decay's save bars, `ShapingCards.tsx`) now derives `tool` from
	 * `svc.tool()` itself, so the argument can no longer drift from it, by
	 * construction of the callers rather than of this function. It stays an
	 * argument regardless, because this and `saveVerified` are the two
	 * writers, and a signature that read the signal internally would force
	 * both of them, and any future caller, through it to get one.
	 */
	const saveMeasurement = (tool: number): Promise<void> => {
		const run = runState();
		// Both halves are the type's, not a policy written here: there are no
		// records to write unless the run is `fitted` AND its captures were this
		// machine's own, so the narrowing is what makes the call below compile.
		// Three narrowings, and the middle one is the load-bearing addition:
		// a verify run's fingerprint describes the machine WITH a shaper on it
		// and must never be written as this tool's baseline. It has its own
		// writer below.
		if (run.kind !== "fitted" || run.purpose.kind !== "baseline" || run.attribution.kind !== "machine") return Promise.resolve();
		const { fingerprint, attribution, contributed, total } = run;
		return screen.commit({
			prepare: lease => { setRunState(lease, { kind: "saving", tool }); },
			// The store and the file together, with no lease in reach: once
			// the measurement is in the store the file has to end up saying
			// the same, whatever a RESET does meanwhile. A save that fails
			// leaves it staged in the store (shaping/store.ts), which is the
			// store's own record that the card does not have it yet.
			effect: async () => {
				store.setMeasurement(tool, { fingerprint, captures: attribution.records, provenance: attribution.provenance });
				await store.save(tool);
			},
			screen: (lease, outcome) => {
				if (!outcome.ok) {
					setRunState(lease, { kind: "failed", why: `could not write ${RESULTS_PATH(tool)}: ${whyOf(outcome.error)}` });
					return;
				}
				setRunState(lease, { kind: "saved", tool, contributed, total });
				// The screen follows the tool just measured: every other card on
				// it is about `tool()`, and leaving them on a different head
				// after a save would show the operator someone else's
				// fingerprint. Through the lease, like every screen write: after
				// a RESET the screen does not jump to a tool because an old save
				// finished.
				setToolNow(lease, tool);
				setCapturePickNow(lease, null);
			},
		});
	};

	const clearRun = (): void => {
		setRunState(now(), { kind: "idle" });
	};

	/* ------------------------------------------------------------- speed sweep */

	/**
	 * The speed-sweep runs the board's own capture directory holds.
	 *
	 * Derived from the SAME listing the Decay card browses — one `rr_filelist`
	 * per connection, shared — so the two cards cannot disagree about what is on
	 * the card, and switching to the Sweep card costs no request of its own.
	 */
	const families = createMemo((): readonly SweepFamily[] => speedFamilies(board().map(e => e.name)));

	/**
	 * The full-step rate of one axis, off the object model.
	 *
	 * On the SERVICE rather than in the card because the card must not be the
	 * place that decides it: the number sets where the "forced vibration" locus
	 * is drawn, and a second derivation would eventually disagree with this one.
	 * Re-derived per read, so a `M350` sent from the console moves the line on
	 * the next poll.
	 */
	const fullStepFor = (axis: Axis): FullStep => fullStepPerMm(base.om.om.move.axes, axis);

	const [sweepPhase, setSweepPhase] = session.signal<SweepPhase>({ kind: "idle" });

	/**
	 * Turn one family of speed-suffixed captures into a `SweepMatrix`.
	 *
	 * Every capture reaches the transform by the same route a fitted one does —
	 * the cached loader, then the worker — so the numbers in the picture are
	 * ones this UI computed from that machine's own bytes, and a file already
	 * downloaded for the Decay card is not downloaded twice.
	 *
	 * Two inputs are NOT guessed here, and neither is negotiable:
	 *
	 *  - `fullStepsPerMm` comes from the object model or the run is refused. It
	 *    decides where the forced-vibration locus is drawn, and a plausible
	 *    default would draw a confident lie (shaping/fullStep.ts).
	 *  - the move DISTANCE comes from `shaping.defaults.distMm`, the same
	 *    setting the Capture card states and Settings edits, because `moveS` is
	 *    distance ÷ speed and nothing in a capture file records how far the
	 *    carriage went. One setting, two readers, no third opinion.
	 *
	 * The tool is `tool()` at the moment of the call — read fresh, not carried
	 * in from an argument, so the head this is attributed to is always
	 * whichever one the shaping-status card's picker currently shows (GIT_90
	 * fix round 1 moved the picker there; the Sweep card had its own until
	 * then). Nothing is written to the card here; `saveSweep` is the separate,
	 * explicit act, for the same reason `saveMeasurement` is.
	 */
	const buildSweep = (family: SweepFamily): Promise<void> => screen.task(async lease => {
		const state = sweepPhase().kind;
		if (state === "loading" || state === "computing") return;
		if (family.members.length === 0) return;
		// The cap lives here, on the one route that would issue the requests —
		// a disabled button is a suggestion, this is the thing that downloads.
		if (family.members.length > MAX_SWEEP) {
			setSweepPhase(lease, { kind: "failed", why: `${family.id} has ${family.members.length} captures; a sweep is capped at ${MAX_SWEEP}.` });
			return;
		}
		const step = fullStepFor(family.axis);
		if (!step.known) {
			setSweepPhase(lease, { kind: "failed", why: step.why });
			return;
		}
		const distMm = base.config.config.shaping.defaults.distMm;
		if (!(Number.isFinite(distMm) && distMm > 0)) {
			setSweepPhase(lease, { kind: "failed", why: "the excitation move has no length — set one in Settings › Input shaping." });
			return;
		}
		const n = tool();
		const channel = family.axis === "Y" ? (1 as const) : (0 as const);
		const rows: Array<{ speed: ReturnType<typeof mmPerS>; csv: string; moveS: ReturnType<typeof seconds>; axis: 0 | 1 | 2 }> = [];
		try {
			for (const [index, member] of family.members.entries()) {
				setSweepPhase(lease, { kind: "loading", done: index, total: family.members.length, file: member.file });
				rows.push({
					speed: mmPerS(member.speed),
					csv: await lease.hold(loader.text(boardRef(member.file))),
					moveS: seconds(distMm / member.speed),
					axis: channel,
				});
			}
			setSweepPhase(lease, { kind: "computing", total: rows.length });
			const matrix = await lease.hold(useEngine().sweep(rows, step.perMm));
			store.setSweep(n, matrix);
			setSweepPhase(lease, { kind: "built", tool: n, family: family.id });
		} catch (err) {
			setSweepPhase(lease, { kind: "failed", why: `${family.id}: ${err instanceof Error ? err.message : String(err)}` });
		}
	});

	/**
	 * Write the selected tool's results — sweep included — to the card.
	 *
	 * Explicit rather than folded into `buildSweep`, and the reason is a
	 * measurement: a nine-speed matrix serialises to 134 KiB, which is a large
	 * upload to put on RRF's embedded server without being asked. The card
	 * states the size beside the button.
	 */
	const saveSweep = (): Promise<void> => screen.task(async lease => {
		const n = tool();
		setSweepPhase(lease, { kind: "saving", tool: n });
		try {
			await lease.hold(store.save(n));
			setSweepPhase(lease, { kind: "saved", tool: n });
		} catch (err) {
			setSweepPhase(lease, { kind: "failed", why: `could not write ${RESULTS_PATH(n)}: ${err instanceof Error ? err.message : String(err)}` });
		}
	});

	/**
	 * Changing tool changes which captures exist, so the selections reset with
	 * it — a stale one would select a different capture, not no capture.
	 *
	 * @invariant tool-change-disarms
	 * @rung 6  choke point — `setTool` is the sole route to a tool change a
	 *          card can reach (it is the only member of `SERVICES.shaping`'s
	 *          returned object that writes `tool`; `setToolNow` itself is a
	 *          closure-local `const`, never returned, so no card can call it
	 *          directly — a TypeScript compile error, not a convention), and
	 *          it now calls `disarmAll()` (control/armed.ts) UNCONDITIONALLY,
	 *          every time, on every caller — there is no `next !== tool()`
	 *          guard to word around. `disarmAll` iterates the same `disarmers`
	 *          Set `createArmed` is the ONLY way to join (test/armed.test.ts
	 *          walks src for a bypass), so a card that arms via `createArmed`
	 *          — which is every two-step control in this codebase, by that
	 *          same walk — is disarmed by construction of calling it, not by
	 *          a comparison someone remembered to write. Falsified in
	 *          test/tool-change-disarms.test.ts: arm, call the REAL
	 *          `svc.setTool`, assert disarmed — including the same-tool case,
	 *          which a conditional disarm would have missed.
	 * @why before this, an arm payload carrying its OWN tool (`{ kind:
	 *      "save", tool }`) was how a stale arm was DETECTED — `save()`
	 *      compared `armed().tool` against `svc.tool()` on every click. The
	 *      review that closed GIT_90 round 2 traced every such comparison and
	 *      found no reachable mis-save, but the mismatch was still
	 *      REPRESENTABLE: two copies of "which tool" existed in the running
	 *      code, and only careful reading kept them from disagreeing. Gabe,
	 *      invoking cant-break-by-design: "it shouldn't be possible to
	 *      mismatch tool identification in the same active code." Removing
	 *      the second copy (the arm payloads no longer carry a tool at all —
	 *      ShapingCards.tsx's Decay/Sweep/Capture save arms) and disarming on
	 *      every tool change makes a stale arm impossible to CLICK rather
	 *      than merely unprofitable to click: by the time a second click
	 *      could fire a write, the control has already reverted to unarmed.
	 */
	const setTool = (next: number): void => {
		setToolNow(now(), next);
		setCapturePick(null);
		// The pick is dropped as well, though it is not what keeps a selection
		// off the wrong tool — `selection` resolving against the tool on screen
		// is (shaping/selection.ts). Dropping it is what makes the tap itself
		// per-tool: a spec both tools happen to rank would otherwise read as
		// having been tapped on a head nobody tapped it on.
		setSpecPick(now(), null);
		disarmAll();
	};

	/**
	 * Bumped by `reload`, read by the load effect: the ONE way a re-read is
	 * asked for. A reload that called `store.load` directly would be a second
	 * loading path beside the effect, free to disagree with it about which
	 * tools exist — and it did nothing for the tools the operator was not
	 * looking at, which is most of the status card.
	 */
	const [revision, setRevision] = session.kept(0);
	const loaded = new Set<number>();
	let lastRevision = -1;
	createEffect(() => {
		// Tracked first so a bump always re-runs this, whatever else is stale.
		const rev = revision();
		if (!base.connected()) {
			loaded.clear();
			lastRevision = -1;
			return;
		}
		const numbers = base.om.om.tools.filter(t => t !== null).map(t => t.number);
		// The selected tool is loaded even on a machine reporting no tools at
		// all, so the rest of the screen has something to render against.
		const wanted = numbers.length > 0 ? numbers : [tool()];
		// A new revision re-reads everything; a re-run caused by the tools array
		// alone fetches only what it has not seen on this connection.
		const asked = rev !== lastRevision;
		lastRevision = rev;
		const missing = asked ? wanted : wanted.filter(n => !loaded.has(n));
		if (missing.length === 0) return;
		for (const n of missing) loaded.add(n);
		// Sequential: RRF's embedded server tolerates very few concurrent
		// requests, and this is a background read behind the live poll.
		void (async () => {
			for (const n of missing) await store.load(n);
		})();
	});

	const resultsFor = (n: number): ToolResults => store.resultsFor(n);

	/**
	 * The matrix the Sweep card is about: ONE accessor, read by the card's Save
	 * gate and by the sentence under it.
	 *
	 * Not two readings of `results().sweep` that happen to be spelled the same
	 * — one value with one name, so "the card says a sweep is held" and "Save
	 * is enabled" cannot come apart (shaping/sweepRun.ts, invariant
	 * the-sentence-and-the-save-gate-are-one-value).
	 */
	const sweepHeld = (): SweepMatrix | null => resultsFor(tool()).sweep;

	/** What the card says, derived from the phase and from `sweepHeld` — see
	 *  `sweepSentence`, which is where the rule and its reasoning live. */
	const sweepState = createMemo((): SweepState => sweepSentence(sweepPhase(), tool(), sweepHeld()));

	/**
	 * The one answer to "which spec is this screen acting on".
	 *
	 * Both acting cards read THIS. The Verify card builds its run request from
	 * it and the Apply card writes its line from it, so the row the Candidates
	 * table shows as pressed is the row both of them use. Each of them used to
	 * work it out for itself — Verify from the tapped index, Apply from
	 * `recommendation()` — which is the defect GIT_108 exists to remove.
	 *
	 * Resolved against `resultsFor(tool())` on every read, so the selection
	 * belongs to the tool on screen by construction rather than by a reset
	 * somebody has to perform (shaping/selection.ts
	 * `a-selection-is-one-of-this-tools-own-results`).
	 *
	 * A plain accessor rather than a `createMemo`. What it costs is two linear
	 * scans of a table an operator reads on one screen; what a memo costs is
	 * that under Solid's SERVER build a memo is evaluated once and frozen, so
	 * every test that drives this service through its real factory would be
	 * reading the selection the tool had before anything was ranked or tapped.
	 * The reactivity is identical either way: the reads inside are the signals.
	 */
	const selection = (): Selection | null => selectionOf(resultsFor(tool()), specPick());

	/** Tap a row: the sole route to a pick, and it takes a SPEC rather than a
	 *  key, so no card is in a position to spell one that names nothing. */
	const select = (spec: ShaperSpec): void => {
		setSpecPick(now(), specKey(spec));
	};

	/** Whether this spec is the selected one — asked by the Candidates table of
	 *  each of its rows, answered from the same value the acting cards read. */
	const isSelected = (spec: ShaperSpec): boolean => {
		const current = selection();
		return current !== null && specKey(current.spec) === specKey(spec);
	};

	/**
	 * The last thing this screen tried and could not do — a failed rank today, a
	 * failed run tomorrow. Empty when there is nothing to report, and cleared by
	 * the next attempt rather than by a timer, so it is still on screen when the
	 * operator looks up.
	 *
	 * Separate from `store.error`, which is specifically "the results file on
	 * the card is not one this build understands". Collapsing them would make a
	 * transient worker failure look like a corrupt file.
	 */
	const [problem, setProblem] = session.signal("");

	/**
	 * What the selected tool's accelerometer setting resolves to on this
	 * machine: an address as its firmware's M955/M956 take one, or why not.
	 *
	 * The SAME derivation the accel service uses (compose/accelService.ts), not
	 * a second `resolveAccel` call: one resolution, two readers. Internal — a
	 * card that wants the address asks `ctx.service("accel")` for it, so there
	 * is one answer on the screen rather than one per service.
	 */
	const accelResolution = (n: number): AccelResolution => accelResolutionFor(base, n);

	/**
	 * May the machine move for this tool right now, and if not, why?
	 *
	 * ONE reading, shared by every control on the screen. It re-derives on each
	 * object-model poll, so what a disabled button says is never older than the
	 * last poll — and, being a fresh `Preconditions.read` every time, it has no
	 * way to return `stale`. Nothing here decides anything: `read` is the
	 * authority and this is a memo over its answer.
	 *
	 * The one refusal this constructs itself is `no-accelerometer` with an EMPTY
	 * address, which is not a machine verdict but a missing setting: with no
	 * usable `accelByTool` entry there is no address to ask the board about. The
	 * copy table (shaping/copy.ts) answers that case in its own words.
	 *
	 * Every other unresolved case — a setting that names a board with no sensor,
	 * a board that has not said which firmware it runs — goes to `read` with the
	 * rest, so it is reported in the same order as the machine's own refusals.
	 */
	const gate = createMemo((): Refusal | null => {
		const sensor = accelResolution(tool());
		if (!sensor.ok && (sensor.why.kind === "unmapped" || sensor.why.kind === "malformed")) {
			return { kind: "no-accelerometer", addr: "" };
		}
		const read = Preconditions.read(base.om.om, base.config.config.shaping, sensor, Date.now());
		return read.ok ? null : read.refusal;
	});

	/**
	 * What `tpost<N>.g` has to say about shaping: the screen's copy of a file on
	 * the card, one entry per tool.
	 *
	 * Every tool's file is read on load, on a connection and on Reload, for the
	 * status card's table (`every-tools-tpost-is-read-into-the-one-copy`,
	 * below). After an action, only the selected tool's file and a file this
	 * app wrote are read again: a four-tool machine would otherwise cost four
	 * downloads at every check, on a board whose HTTP server tolerates very few
	 * requests.
	 *
	 * `kept`, not a session signal: this is what the card says, and a RESET does
	 * not change the card. It is read again after one (the check effect below),
	 * and the last reading stands until that answer arrives.
	 *
	 * @invariant the-tpost-reading-is-the-latest-read
	 * @rung 7  sole-constructor — the copy lives in `macroReads`
	 *          (util/latestRead.ts), which is handed the signal and returns no
	 *          setter. A reading is stored only by the function `begin` hands
	 *          a read that is going out, and that function is dead once a later
	 *          read of the tool begins or the copy is forgotten. So a slow read
	 *          cannot land over a later one, and a read from a connection that
	 *          has gone cannot land at all: the disconnect's `forgetAll`
	 *          empties the copy and retires the reads in one call.
	 *          test/shaping-configured-read.test.ts answers two reads in the
	 *          wrong order, and answers one after a disconnect
	 * @why every action that can change the file is followed by a read (#286),
	 *      so two reads are often out at once. The older one landing last
	 *      would put back a file the card no longer holds. And a disconnect
	 *      emptied the copy while the old connection's read was still out,
	 *      which then showed the old machine's line on the new connection
	 * @limit this is about the one copy. Nothing stops a new flow downloading
	 *        `toolMacroPath` for itself and holding a second one; a type for
	 *        the macro's text that only `checkMacro` can make would
	 */
	const macroReads = latestRead<MacroRead>(session.kept<Readonly<Record<number, MacroRead>>>({}));
	const macroFor = (n: number): MacroRead => macroReads.get(n) ?? { kind: "unread" };
	/**
	 * Read a tool's macro from the card and hold what it says.
	 *
	 * The reading on screen stays until the answer is in: only a tool nobody
	 * has read shows `reading`, so a check after an action that did not write
	 * the file does not blank a line that is most often still true.
	 */
	const checkMacro = async (n: number): Promise<void> => {
		const land = macroReads.begin(n);
		if (macroFor(n).kind === "unread") land({ kind: "reading" });
		try {
			// The line and its comment, from one text (shaping/toolMacro.ts
			// `macroReadOf`).
			land(macroReadOf(await base.connector.download(toolMacroPath(n))));
		} catch (err) {
			// A tool with no post-select macro is ordinary, and is not the same
			// news as a transfer that failed — the operator can create the one
			// and can only retry the other.
			land(err instanceof FileNotFoundError ? { kind: "absent" } : { kind: "unreadable" });
		}
	};
	/**
	 * This app's write of a tool's macro has just ended, whichever way.
	 *
	 * What the screen held was read before the write, and so was every read
	 * still out: both go. Nothing is put in their place — the line this app
	 * sent is what it MEANT the file to hold, not what the file holds. The
	 * count is an input of the check effect (below), which reads the file
	 * again: at once if nothing is under way, else when that ends.
	 *
	 * @invariant configured-after-a-write-is-a-read-made-after-it
	 * @rung 6  choke-point — `applyShaper` is the one flow that uploads
	 *          `toolMacroPath`, and it calls this in the `finally` of that
	 *          upload. `forget` (util/latestRead.ts) empties the tool's copy
	 *          and retires the reads out for it in one call, so the next value
	 *          the copy can hold comes from a read begun after this.
	 *          test/shaping-configured-read.test.ts resets the screen while
	 *          the upload is on the wire, on a card that does not keep the
	 *          write
	 * @why a RESET during the upload read the old file and ended the apply's
	 *      hold on the screen, so no check followed the write. The apply then
	 *      stored the line it had sent as the file's reading (#286)
	 * @debt a NEW flow that uploads the macro must call this itself. Promote
	 *       with `the-tpost-file-is-checked-after-every-action`'s promotion:
	 *       hand the connector's write methods out only inside
	 *       `Epoch.commit`'s `effect`, and make this part of that step
	 */
	const [macroWrites, setMacroWrites] = session.kept(0);
	/** The tools whose file this app wrote and has not read since. The check
	 *  effect reads each of them, whichever tool is selected: the table shows
	 *  every tool's row, and SAVE may be for any of them. */
	const writtenUnread = new Set<number>();
	const macroWritten = (n: number): void => {
		macroReads.forget(n);
		writtenUnread.add(n);
		setMacroWrites(writes => writes + 1);
	};

/**
	 * What installing a shaper is doing right now.
	 *
	 * Its own signal rather than an arm of `BatchState`, for the reason the
	 * sweep has one: the two answer different questions and can be looked at
	 * together. A measurement's progress overwriting "the macro was written"
	 * would take away the only confirmation the operator gets that the machine
	 * will still be shaped after the next toolchange.
	 */
	const [applyState, setApplyState] = session.signal<ApplyState>({ kind: "idle" });

	/**
	 * Install a shaper, one of the two ways there are.
	 *
	 * They are separate ACTS and not a preference, which is why `how` is a
	 * closed union rather than a boolean and why each has its own confirm:
	 *
	 *  - `send` puts `M593` on the machine NOW. It lasts until the firmware is
	 *    reset or the next toolchange runs `tpost<N>.g` over the top of it, so
	 *    it is the one to use while deciding.
	 *  - `macro` rewrites the `M593` line in `tpost<N>.g`, which is what makes
	 *    the shaper the tool's own — RRF runs that file every time the carriage
	 *    is picked up. It survives a reset, and it is the one that changes what
	 *    the machine does tomorrow.
	 *
	 * An operator who meant one and got the other has either lost their setting
	 * at the next toolchange or changed their machine permanently by accident,
	 * and neither is recoverable by looking at the screen afterwards.
	 */
	/**
	 * @invariant a-board-effect-is-always-recorded
	 * @rung 6  choke-point — the three flows here that change the board or
	 *          the card (`applyShaper`, `saveMeasurement`, `saveVerified`) run
	 *          through `Epoch.commit` (util/epoch.ts), which is the one place
	 *          the order is written: `prepare` is held on the lease, then
	 *          `effect` and `record` run to the end and are handed NO lease —
	 *          so there is nothing in their scope to stop them with — and only
	 *          `screen` gets the lease back. A RESET during `prepare` ends the
	 *          flow with nothing changed; a RESET after it cannot stop the
	 *          record. test/shaping-supersede.test.ts holds the effect open
	 *          across a RESET, lets the board accept it, and reads the store,
	 *          the macro cache and the uploads; test/epoch.test.ts pins
	 *          `commit` itself
	 * @why RESET supersedes what is in flight, and a flow that stopped dead on
	 *      being superseded left an M593 on the machine, or a rewritten
	 *      tpost<N>.g on the card, with no record of it anywhere and nothing
	 *      on the reset screen to say so
	 * @note `applyShaper` has an effect and NO record step. What it changes
	 *       is the board's shaper or the tool's tpost file, and each of those
	 *       is its own record: the screen reads RUNNING from the board and
	 *       SAVED from the file. The results file is not written by an apply
	 *       (Gabe, 2026-12-10, #286: "remove it, the machine is the source.";
	 *       shaping/results.ts `the-results-file-holds-no-applied-record`).
	 *       It still runs through `commit`, for `prepare`'s rule: a RESET
	 *       before the change ends the apply with nothing done
	 * @note a RUN is the fourth thing that changes the board's shaper, and it
	 *       is not one of these flows: it is `Procedure.run`, which has no
	 *       lease at all. What it changes is NOT written down anywhere: the
	 *       board reports its own shaper, and the screen's RUNNING line reads that
	 *       and nothing else (#258, #286, shaping/shapingOff.ts)
	 * @debt nothing makes a NEW board-changing flow use `commit` rather than
	 *       `task` — a new bypass route, which is what rung 6 fails to.
	 *       Promote to 7 by handing the connector's write methods to this
	 *       service only inside `commit`'s `effect`, so a write outside one
	 *       does not compile
	 */
	const applyShaper = (n: number, spec: ShaperSpec, how: "send" | "macro"): Promise<void> => {
		if (applyState().kind === "working") return Promise.resolve();
		const line = cmd.inputShaping(spec);
		const path = toolMacroPath(n);
		return screen.commit({
			// Before anything on the board has changed. A RESET in here ends
			// the apply with nothing done — so a second apply started after the
			// RESET is the only one that goes on to change the machine.
			prepare: async (lease): Promise<string | null> => {
				setApplyState(lease, { kind: "working", how });
				if (how === "send") return null;
				// Read-modify-write against the file that is there NOW. Never a
				// cached copy: `macroFor` may hold a line read minutes ago, and
				// writing a whole file back from a stale read would silently
				// discard anything edited in between.
				try {
					return await base.connector.download(path);
				} catch (err) {
					// A tool with no post-select macro is an ordinary machine, so
					// this creates one. Any other failure is a transfer to retry
					// and must not be turned into an overwrite of a file we could
					// not read.
					if (!(err instanceof FileNotFoundError)) throw err;
					return `; created by dwc-ng for T${n}\n`;
				}
			},
			// The machine, or the card, changes here.
			effect: async (text): Promise<void> => {
				if (text === null) await base.connector.sendCode(line);
				else {
					// The line, and beside it the comment the tools table reads
					// this tool's measured X and Y from: the tool's measurement
					// as this page holds it now, with its own date. A tool the
					// card says has no measurement gets no comment, and a stale
					// one is removed. A tool whose results file this page has
					// not read, could not read or cannot parse keeps the
					// comment its file has (shaping/toolMacro.ts
					// `ShapingNoteWrite`, shaping/store.ts `MeasurementHeld`).
					const held = store.measurementOf(n);
					let note: ShapingNoteWrite;
					switch (held.kind) {
						case "measured":
							note = shapingNoteWrite(held.measurement.fingerprint, held.measurement.provenance.kind === "measured" ? held.measurement.provenance.at : null);
							break;
						case "none":
							note = { kind: "remove" };
							break;
						case "unknown":
							note = { kind: "keep" };
							break;
					}
					// Accepted or not, the file may no longer be what was read.
					try {
						await base.connector.upload(path, writeShaping(text, line, note));
					} finally {
						macroWritten(n);
					}
				}
			},
			// No `record`: nothing is written down, because the machine is the
			// record (Gabe, 2026-12-10, #286: "remove it, the machine is the
			// source."). RUNNING reads the board and SAVED reads the tpost
			// file, which a SAVE has just asked for again (`macroWritten`). The
			// results file is not written here at all (shaping/results.ts
			// `the-results-file-holds-no-applied-record`), so there is no
			// "changed but not recorded" outcome to report.
			screen: (lease, outcome) => {
				setApplyState(lease, outcome.ok
					? { kind: "done", how, line }
					: { kind: "failed", why: `${how === "send" ? "sending" : "writing"} ${line}: ${whyOf(outcome.error)}` });
			},
		});
	};

/**
	 * Write what a verify run measured, as a comparison rather than as a
	 * measurement.
	 *
	 * The mirror of `saveMeasurement`, and it can only be reached with a verify
	 * batch: the baseline and the spec it needs exist ONLY in that arm of
	 * `BatchPurpose`, so there is no way to call this with a plain measurement
	 * and no way to call `saveMeasurement` with this one.
	 *
	 * `verifyAnalysis` is the sole producer of the verified brand
	 * (shaping/store.ts) — the numbers on the card are derived from the two
	 * fingerprints here and are never asserted, so a file cannot claim a shaper
	 * was verified.
	 */
	const saveVerified = (n: number): Promise<void> => {
		const run = runState();
		if (run.kind !== "fitted" || run.purpose.kind !== "verify" || run.attribution.kind !== "machine") return Promise.resolve();
		const { purpose, fingerprint, contributed, total } = run;
		return screen.commit({
			prepare: lease => { setRunState(lease, { kind: "saving", tool: n }); },
			effect: async () => {
				store.addVerified(n, verifyAnalysis(purpose.baseline, candidateFor(purpose.spec, purpose.baseline), fingerprint));
				await store.save(n);
			},
			screen: (lease, outcome) => {
				if (!outcome.ok) {
					setRunState(lease, { kind: "failed", why: `could not write ${RESULTS_PATH(n)}: ${whyOf(outcome.error)}` });
					return;
				}
				setRunState(lease, { kind: "saved", tool: n, contributed, total });
				setToolNow(lease, n);
			},
		});
	};

	// The accelerometer's rate and resolution used to live here. They are
	// `ctx.service("accel")` now (shaping/accelService.ts): the EAGER Settings
	// card needs them, and reaching them through THIS service is what dragged
	// the whole Lab onto every cold load (#126).

	/**
	 * Rank the selected tool's fingerprint through the worker.
	 *
	 * It lives on the SERVICE rather than on a card because two cards offer it —
	 * the status card's step list and (task F1) the Candidates table's own Rank
	 * button — and a ranking computed two ways is a ranking that can disagree
	 * with itself. Pure compute: no motion, so the gate does not apply; the only
	 * precondition is a fingerprint to rank.
	 */
	const [ranking, setRanking] = session.signal(false);
	const rank = (): Promise<void> => screen.task(async lease => {
		const n = tool();
		const fingerprint = fingerprintOf(resultsFor(n));
		if (fingerprint === null || ranking()) return;
		setRanking(lease, true);
		setProblem(lease, "");
		try {
			// The Pareto front, not the top N by residual. A plain slice of the
			// residual order returned forty rows of ONE shaper on Gabe's
			// machine (engine/rank.ts `shortlist`), which hid that a trade
			// between ringing and smoothing existed at all.
			store.setCandidates(n, shortlist(await lease.hold(useEngine().rank(fingerprint)), RANKED_KEPT));
		} catch (err) {
			// A worker that failed is not a machine that refused, and the
			// operator has to be able to tell them apart: a silent failure here
			// reads as "Rank does nothing", which is how the store-proxy clone
			// bug survived being written.
			setProblem(lease, `ranking failed: ${err instanceof Error ? err.message : String(err)}`);
		} finally {
			setRanking(lease, false);
		}
	});

	/* ------------------------------------------------------------ the machine */

	/**
	 * The screen's ONE motion slot, and the only writer of it.
	 *
	 * A Shaping screen may have a Capture card and a Verify card on it at once,
	 * and both drive the carriage. Two runs in flight is not a state a machine
	 * can be in, so it is not a state this screen can express: `beginMotion`
	 * hands back the writer, or null when the slot is taken, and there is no
	 * setter beside it for a card to reach past it with.
	 *
	 * @invariant one-run-at-a-time-per-screen
	 * @rung 7  capability object — a card cannot report motion without a
	 *          reporter, the only producer of a reporter is `beginMotion`, and
	 *          `beginMotion` returns null while `motionBusy` holds. The signal's
	 *          setter is closed over and never handed out, so "two cards each
	 *          driving the machine and each reporting over the other" is not
	 *          expressible. A reporter also stops working once its own run has
	 *          ended — by its own terminal report or by ABORT — and it writes
	 *          through its run's lease (`a-superseded-write-lands-nowhere`), so
	 *          a late event from an abandoned run cannot overwrite a fresh
	 *          one's progress
	 * @why the run this screen starts sends a 200 mm/s G1 with nobody's hand on
	 *      the jog wheel. Two of them interleaved would each be re-checking the
	 *      carriage against ITS plan's expected position and finding the other
	 *      one's move — every step refused, the machine moving anyway, and two
	 *      restores racing at the end
	 */
	const [motion, setMotion] = session.signal<MotionState>({ kind: "idle" });

	/**
	 * The run that holds the slot, as the three things the service may do to it.
	 *
	 * `stop` is the operator's (ABORT, RESET): nothing more is sent, the restore
	 * included. `cancel` is the screen's (it went away): the run ends early and
	 * the restore still goes out. They are separate values on purpose — one
	 * skips a restore and one may not — and `end` finishes the run's say over
	 * the motion slot without touching the machine at all.
	 */
	type LiveRun = {
		readonly stop: SendStop;
		readonly cancel: AbortController;
		/**
		 * The slot's last word from this run: it shows `state`, the slot is
		 * free, and nothing this run reports afterwards reaches the screen. The
		 * ONE way a run leaves the slot — its own terminal report and ABORT both
		 * come through here.
		 */
		readonly end: (state: MotionState) => void;
	};
	let current: LiveRun | null = null;

	/**
	 * A run's handle on the screen: the only writer of the motion slot, the
	 * only route by which a run's captures become a batch, and the two signals
	 * that end it.
	 */
	type MotionSlot = {
		readonly signal: AbortSignal;
		/** Read-only here: tripping it is control/machineAbort.ts's alone. */
		readonly stop: SendStop;
		readonly report: (state: MotionState) => void;
		/**
		 * Hand over what THIS run measured.
		 *
		 * On the slot and not on the service, so that a superseded run has
		 * nowhere to deliver to: the batch writer is reachable only through a
		 * slot, and it writes through the run's lease — dead after a RESET, and
		 * dead once a NEWER run has taken the slot. An aborted run with nothing
		 * newer after it still delivers, which is what the old Cancel did with
		 * a stopped run's partial captures.
		 */
		readonly fitted: (records: readonly CaptureRecord[], purpose?: BatchPurpose, under?: Conditions | null) => void;
		/**
		 * Bytes this run already paid for, put where the Decay card looks.
		 *
		 * On the slot for the reason `fitted` is, with one difference: it is
		 * dead after a RESET and NOT after a newer run. A file's bytes and its
		 * fit are true whichever run is on screen; they are only unwanted on a
		 * screen that was reset, which is to show no fit at all (#278).
		 */
		readonly remember: (file: string, csv: string, fit: Mode | NoFit) => void;
		/**
		 * This run wrote capture files, so the listing is out of date: read it
		 * again. Not after a RESET — a reset screen has asked for no listing,
		 * and a dropped run asking for one would be RESET's own request to the
		 * board, a moment late.
		 */
		readonly listingChanged: () => void;
	};

	const beginMotion = (): MotionSlot | null => {
		if (motionBusy(motion())) return null;
		// A new run supersedes the last one: whatever that run, or an ABORT of
		// it, still has in flight writes nowhere from here on.
		const lease = runs.advance();
		// The session this run began in, for what must outlive a newer run but
		// not a RESET (`remember`, `listingChanged`).
		const begunIn = now();
		const cancel = new AbortController();
		const stop = new SendStop();
		let reporting = true;
		const run: LiveRun = {
			stop,
			cancel,
			end: (state: MotionState): void => {
				reporting = false;
				if (current === run) current = null;
				setMotion(lease, state);
			},
		};
		current = run;
		// A new run is a new subject: what the last ABORT did is no longer the
		// thing to read under the bar.
		setAbortState(lease, { kind: "idle" });
		return {
			signal: cancel.signal,
			stop,
			report: (state: MotionState): void => {
				if (!reporting) return;
				// A run that has reported a terminal state is finished with the
				// slot. Freeing it here rather than in the caller means a caller
				// that forgot cannot leave the screen unable to run again.
				if (motionBusy(state)) setMotion(lease, state);
				else run.end(state);
			},
			fitted: (records, purpose = { kind: "baseline" }, under = null): void => {
				setFitted(lease, records, purpose, under);
			},
			remember: (file, csv, fit): void => {
				begunIn.write(() => {
					const ref = boardRef(file);
					loader.remember(ref, csv);
					fitCache.remember(ref.key, fit);
				});
			},
			listingChanged: (): void => {
				begunIn.write(refreshBoard);
			},
		};
	};

	// A screen that goes away takes its run with it. Services die with their
	// screen (see the module header), and an unattended run whose progress
	// nobody can see is worse than a cancelled one. This is `cancel` and not
	// `stop`: nobody asked for the machine to be left as it is, so the restore
	// is sent — the abort reaches the generator's `finally`.
	//
	// It is also the ONLY cancel left. The Capture card's own Cancel button was
	// removed (Gabe, 2026-12-09, #254: "Remove it"); ABORT and RESET below are
	// what the operator has instead.
	onCleanup(() => current?.cancel.abort());

	/**
	 * What ABORT is doing or did. Its own signal, like `applyState`: it is a
	 * fact about the machine, and it has to be sayable when no run exists.
	 */
	const [abortState, setAbortState] = session.signal<AbortState>({ kind: "idle" });

	/**
	 * ABORT: stop all machine motion (Gabe, 2026-12-09, #254).
	 *
	 * Always callable — there is no state it refuses in, which is the ruling
	 * ("cancel should cancel, period"). In order, and the first three are
	 * synchronous:
	 *
	 *  1. every armed confirm is disarmed, so the next click cannot start a run;
	 *  2. this tab's run, if there is one, is stopped — it sends nothing more,
	 *     and NOT its restore, which is a tool change and a move
	 *     (control/machineAbort.ts trips it before the code goes out);
	 *  3. the screen shows that run as ended by ABORT, from the tally it had
	 *     itself reported, and the slot is free — in EVERY state, the browser's
	 *     own fitting included (`stoppedShort` cannot return a busy state). Not
	 *     when the run notices: a run stuck on a board that is not answering
	 *     never would;
	 *  4. the firmware line's stop command is sent, through the same connector
	 *     every other code uses — so the dev write guard applies to it.
	 *
	 * What the board answers is written through a lease on the run generation
	 * ABORT was pressed in. A run started before the answer arrives, or a RESET,
	 * supersedes it: the answer is about a run that is no longer on the screen.
	 */
	const abort = async (): Promise<void> => {
		disarmAll();
		const run = current;
		const lease = runs.lease();
		const sending = abortMachine(
			{ connector: base.connector, om: base.om.om },
			run === null ? [] : [run.stop],
			state => { setAbortState(lease, state); },
		);
		const rest = stoppedShort(motion(), "abort");
		if (run === null) setMotion(lease, rest);
		else run.end(rest);
		await sending;
	};

	/**
	 * RESET: put the screen back to what a fresh page load shows, and send the
	 * machine NOTHING (Gabe, 2026-12-09, #254 and #278).
	 *
	 * This is `resetScreen` (shaping/screenReset.ts) and nothing beside it:
	 * what a reset does and in what order are decided there, in a module that
	 * is handed these four members and no connector (`reset-sends-nothing`).
	 * So nothing is added HERE — a line after the call would be a line that
	 * can reach `base.connector`.
	 *
	 * There is no list of things to clear, here or there. `restart` is the
	 * session's own: every `session.signal` and `session.held` above goes back
	 * to how it began, because the session made it
	 * (`reset-leaves-a-fresh-screen`).
	 */
	const reset = (): void => resetScreen({
		disarm: disarmAll,
		motion,
		dropRun: (): boolean => {
			const run = current;
			if (run === null) return false;
			abandonRun(run.stop);
			current = null;
			return true;
		},
		// Everything in flight from before this point — a run's reports and its
		// fit, an apply, a rank, a save, an ABORT's answer — writes nowhere
		// from here on (`a-superseded-write-lands-nowhere`), and every piece of
		// session state is as a fresh load starts it.
		restart: () => { session.restart(); },
		setMotion: state => { setMotion(now(), state); },
	});

	/**
	 * Hand a finished measure run's captures to the batch state the Decay card
	 * already reports and saves from. Reached only through a run's own slot
	 * (`MotionSlot.fitted` above) — it is not a member of the service.
	 *
	 * Two states rather than one, on purpose. `MotionState` is what the MACHINE
	 * did; `BatchState` is what the MEASUREMENT came to, and it is the thing
	 * `saveMeasurement` writes against a tool through its own armed confirm. A
	 * run that lands twelve captures has not measured anything until they are
	 * fitted, and fitting them is not a motion.
	 */
	const setFitted = (
		lease: Lease,
		records: readonly CaptureRecord[],
		purpose: BatchPurpose = { kind: "baseline" },
		under: Conditions | null = null,
	): void => {
		const fingerprint = aggregate(records.map(r => ({ axis: r.axis, fit: r.fit })));
		setRunState(lease, {
			kind: "fitted",
			fingerprint,
			purpose,
			// This machine's own captures, by construction: they came off it a
			// moment ago through `Procedure.run`.
			attribution: {
				kind: "machine",
				records: [...records],
				// MEASURED, with what the run planned against — #57's
				// requirement 1. `under` is the run's own record (`conditionsOf`
				// off the accepted plan), never re-derived here; this service
				// has no business forming a second opinion about an
				// acceleration a run already read.
				//
				// The `unknown` arm is reachable only for a run that captured
				// something without ever planning a ring — which is a sweep,
				// whose captures the Capture card returns on before they ever
				// reach here. It is written out rather than asserted away
				// because a wrong `measured` claim is worse than an honest
				// "cannot be checked": one arms a confirm, the other blesses a
				// number nobody recorded the conditions for.
				provenance: under === null
					? { kind: "unknown", why: "this run did not record the machine state it ran under" }
					: { kind: "measured", at: new Date().toISOString(), under },
			},
			contributed: fingerprint.n.X + fingerprint.n.Y,
			total: records.length,
		});
	};

	/**
	 * The machine in front of the operator, as the evidence layer's two facts.
	 *
	 * On the SERVICE and not in a card, for the reason `fullStepFor` is: a card
	 * that read the travel acceleration for itself (`move.travelAcceleration`
	 * on 3.6, `move.motionSystems[0]` on 3.7) would be a second
	 * derivation of the number a stored measurement is checked against, and the
	 * two would eventually disagree about whether a fingerprint is current.
	 * `travelAcceleration` is the same sole reader `Preconditions.read` uses to
	 * plan a run, so what supersedes a measurement and what a run was planned
	 * with come off one expression.
	 */
	const machineNow = (): MachineNow => ({ tool: tool(), accelMmPerS2: travelAcceleration(base.om.om) });

	/**
	 * Which cards on THIS screen can actually carry out which step.
	 *
	 * The status card lists the workflow and reports each step's readiness, but
	 * it does not run any of them: the Capture card owns the capture run, the
	 * Sweep card the sweep, and so on, each with its own armed confirm. So the
	 * button here calls the owning card's handler or is disabled — it never
	 * grows a second implementation of a run, which on a screen with a status
	 * card and a doing card is exactly the duplication that goes wrong.
	 *
	 * It is also a real state rather than scaffolding: compositions are the
	 * operator's, and a Shaping screen they have removed the Capture card from
	 * genuinely cannot measure. Saying which card does it is the useful answer.
	 */
	const [offered, setOffered] = session.kept<readonly ShapingStep[]>([]);
	const handlers = new Map<ShapingStep, () => void>();
	const offer = (step: ShapingStep, run: () => void): (() => void) => {
		handlers.set(step, run);
		setOffered(list => (list.includes(step) ? list : [...list, step]));
		const withdraw = (): void => {
			handlers.delete(step);
			setOffered(list => list.filter(s => s !== step));
		};
		onCleanup(withdraw);
		return withdraw;
	};
	const runStep = (step: ShapingStep): void => {
		handlers.get(step)?.();
	};

	// Ranking has no card of its own to come from — it is arithmetic this
	// service performs — so the service offers it and the step list needs no
	// special case for the one step that is always available.
	offer("rank", () => void rank());

	/**
	 * CHECK THE FILE: read the selected tool's `tpost<N>.g` again at every
	 * moment it may have changed, or the screen's copy of it may be old.
	 *
	 * Gabe, 2026-12-09 (#286): "the truth needs to be represented, so on screen
	 * load we check, after a send, we check, any action that should change the
	 * setting on the tool or the file, should check both the tool and the file".
	 * The TOOL's half is `move.shaping`, which the object model streams, so it
	 * needs no read. This is the file's half.
	 *
	 * The moments are this effect's inputs, and there is no list of call sites
	 * beside it: a connection, the selected tool, Reload (`revision`), RESET
	 * (`session.generation`), this app's write of the file ending
	 * (`macroWrites`), and `acting` going false — which is a Measure,
	 * Sweep or Verify ending or being stopped, an Apply by either act
	 * finishing, and an ABORT's answer arriving. Nothing is read WHILE one of
	 * those is under way: the board is busy, and the answer would be old at
	 * once.
	 *
	 * One download per check, of one small file, and never on a timer.
	 *
	 * @invariant the-tpost-file-is-checked-after-every-action
	 * @rung 6  choke-point — the flows that change the board's shaper or the
	 *          macro all show themselves in `motion`, `applyState` or
	 *          `abortState`, and this effect reads all three through `acting`.
	 *          test/shaping-configured-read.test.ts drives load, tool select,
	 *          both applies, a run's end, Reload and RESET
	 * @why the screen showed a shaper from this app's own note of what it once
	 *      did (#286). A file edited by hand, a write the card did not keep, or
	 *      a run that changed the board left the screen stating something the
	 *      machine did not hold, with nothing to correct it until a reload
	 * @debt a NEW flow that changes the macro and is not one of those three
	 *       signals is not followed by a check — a new bypass route. Promote
	 *       by making the check part of `Epoch.commit`'s `screen` step
	 */
	const acting = createMemo((): boolean =>
		motionBusy(motion()) || applyState().kind === "working" || abortState().kind === "sending");
	createEffect(() => {
		// Tracked, never compared: each is a reason to read again.
		revision();
		session.generation();
		macroWrites();
		if (!base.connected()) {
			// A new connection may be a different machine. Its files are not
			// these, and neither is the answer to a read still out.
			macroReads.forgetAll();
			writtenUnread.clear();
			return;
		}
		const n = tool();
		if (acting()) return;
		// The selected tool, and any tool whose file this app has written
		// since it was last read: SAVE may be for a tool that is not selected.
		const due = [n, ...[...writtenUnread].filter(written => written !== n)];
		writtenUnread.clear();
		untrack(() => { for (const each of due) void checkMacro(each); });
	});

	/**
	 * THE OTHER TOOLS' FILES: the status card's table has a row for every
	 * tool, and each row is that tool's `tpost<N>.g` (Gabe, 2026-12-10, #286:
	 * "back in the table should be values written to the tpost file").
	 *
	 * The effect above reads the SELECTED tool's file at every moment it may
	 * have changed. This one reads every other tool's, at the three moments
	 * the owner approved for them: screen load, a connection, and Reload
	 * (`revision`). A tool that appears in the object model later is read
	 * when it appears. One at a time, in tool order, and never on a timer:
	 * the board's HTTP server tolerates very few requests.
	 *
	 * Both effects store through `checkMacro`, into the one copy
	 * (`macroReads`). There is no second cache.
	 *
	 * @invariant every-tools-tpost-is-read-into-the-one-copy
	 * @rung 6  choke-point — `checkMacro` is the one function that downloads
	 *          `toolMacroPath` for the screen and the one writer of
	 *          `macroReads`; this effect and the one above are its two
	 *          callers. test/shaping-tpost-table-reads.test.ts drives load,
	 *          Reload, a reconnect, tool select and a SAVE for a tool that is
	 *          not selected, and counts the downloads
	 * @why the copy held the selected tool's file alone, so a table with a
	 *      row per tool had nothing to show for the others
	 * @debt the selected tool's read and this walk are two readers, so two
	 *       tpost downloads can be out at once. Promote by one queue for
	 *       every read of the card that this service makes
	 */
	const otherTools = createMemo((): readonly number[] => {
		const selected = tool();
		return (base.om.om.tools ?? []).flatMap(t => (t === null || t.number === selected ? [] : [t.number]));
	}, [], { equals: (a, b) => a.length === b.length && a.every((n, i) => n === b[i]) });
	const walked = new Set<number>();
	let walkedRevision = -1;
	let walk = 0;
	createEffect(() => {
		const rev = revision();
		if (!base.connected()) {
			walked.clear();
			walkedRevision = -1;
			walk += 1;
			return;
		}
		// A new revision reads every other tool again. A re-run caused by the
		// tool list or the selection reads only a file not read on this
		// connection: the newly selected tool is the effect above's.
		if (rev !== walkedRevision) walked.clear();
		walkedRevision = rev;
		const selected = untrack(tool);
		walked.add(selected);
		const due = otherTools().filter(n => !walked.has(n));
		if (due.length === 0) return;
		for (const n of due) walked.add(n);
		const mine = ++walk;
		void (async () => {
			for (const n of due) {
				// A disconnect, or a later walk, ends this one.
				if (mine !== walk || !untrack(base.connected)) return;
				await checkMacro(n);
			}
		})();
	});

	/** Re-read every tool's file from the card. The results live in files the
	 *  operator can also edit or copy in, exactly like the height map.
	 *
	 *  This is also the one gesture that means "the card is not what I last
	 *  read", so it drops the two session caches with it: the downloaded CSV
	 *  text and the fits taken from it. Re-running a capture under a name that
	 *  already exists is the ordinary way these files change, and a reload that
	 *  kept either would show yesterday's ring-down under today's file name. */
	const reload = (): void => {
		forgetCaptures();
		setRevision(r => r + 1);
	};

	return {
		store, tool, setTool, resultsFor, reload,
		motion, beginMotion, abort, abortState, reset,
		// Which session of the screen this is: a new value after every RESET.
		// The Lab's loader keys every card body on it (cards/ShapingCards.tsx
		// `ShapingSessionScope`), so a card's own signals and charts are
		// thrown away with the session rather than cleared one by one.
		session: session.generation,
		results: (): ToolResults => resultsFor(tool()),
		capturePick, setCapturePick, imports, beginImport, loadCapture: loader.text,
		board, boardState, boardError, wantBoard, refreshBoard, liveness,
		runState, fitCaptures, saveMeasurement, clearRun, machineNow,
		fits, families, fullStepFor, sweepState, sweepHeld, buildSweep, saveSweep,
		selection, select, isSelected, specPick,
		gate, macroFor, rank, ranking, problem, offer, runStep,
		applyShaper, applyState, saveVerified,
		offers: (step: ShapingStep): boolean => offered().includes(step),
		// Whether a step's OWNING card is on the screen at all, which is a
		// different fact from whether it has offered to run the step: the first
		// is the operator's composition, the second is whether that card has a
		// run control yet. Telling them apart is what stops an unbuilt step
		// reading as a broken one.
		onScreen: base.onScreen,
	};
}
