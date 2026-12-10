/**
 * The per-tool shaping results, in memory and on the card, and the one place a
 * candidate can become a VERIFIED candidate.
 *
 * Three invariants live here.
 *
 * @invariant verified-is-a-type
 * @rung 7  sole-constructor type — `VerifiedCandidate` carries a brand keyed by
 *          a `unique symbol` that this module declares and does not export.
 *          Outside this file the key cannot be NAMED, so no object literal,
 *          spread, `satisfies` or structural widening produces one: the type is
 *          reachable only by calling verifyAnalysis(), which needs a baseline
 *          Fingerprint, a Candidate and a measured Fingerprint — each itself
 *          mintable only by its own engine module. "This shaper was measured on
 *          the machine" therefore cannot be asserted, only earned
 * @why the Apply card's whole job is the difference between "the impulse model
 *      predicts this is good" and "the machine was measured with it on". The
 *      2026-08-22 prototype found a shaper the model rated best that introduced
 *      a NEW 38 Hz ring — a predicted-good candidate is not a verified one, and
 *      a boolean field saying `verified: true` would let any code claim it was
 * @limit a TypeScript brand is defeated by an explicit `as VerifiedCandidate`
 *        or a trip through `any`; the language has no stronger seal. That
 *        residue is what test/shaping-motion-fence.test.ts backstops — it is a
 *        BACKSTOP for the cast, not the mechanism for the type
 *
 * @invariant results-persist-through-one-writer
 * @rung 6  choke-point — RESULTS_PATH is imported by this module alone, so the
 *          card file has exactly one reader (`loadFromCard`) and one writer
 *          (`writeFile`, which `save` and `saveApplied` both end in), and
 *          both go through parseResults/serializeResults. `writeFile` also
 *          creates the directory chain the path needs, so "wrote the file" and
 *          "the place it goes exists" are one act rather than a precondition
 *          on whoever calls it
 * @why per-tool results written from two places would interleave a half-built
 *      session over a finished one, and a reader that skipped parseResults
 *      would put hand-edited numbers straight into a ranking
 * @debt the path is a plain string (see results.ts); promote by branding it so
 *       a second writer cannot address the file at all. Tracked on GitHub #19.
 *
 * @invariant absence-of-a-file-is-not-evidence-about-memory
 * @rung 6  disjoint containers behind a single load choke point — a tool's results
 *          live in TWO separately-held stores rather than one: `cards`, the
 *          mirror of what the results file said, and `staged`, the work this
 *          session produced and has not written. The load path is
 *          `loadFromCard`, a MODULE-LEVEL function outside
 *          createShapingStore's closure, and the only writer it is handed is
 *          a `put` that addresses the card mirror. `setStaged` is a
 *          closure-local `const` that is not in its scope at all, so a load
 *          that erased unsaved work is not a mistake to review for — the name
 *          does not resolve and the file does not compile. The empty value a
 *          missing file produces therefore has nowhere to land except the
 *          mirror, whatever anyone writes in loadFromCard later.
 *
 *          NOT rung 7, and the distinction is the point: the compile barrier
 *          covers loadFromCard's BODY, not the whole invariant. The adapter
 *          `load` hands it as `put` is written inside the factory, where
 *          `setStaged` IS nameable, so editing that one line to clear staged
 *          compiles and reproduces GitHub #100 exactly. What stops that is
 *          test/shaping-results.test.ts, which is rung 3 doing the work at the
 *          seam. Rung 6 is the honest reading — one route, sealed against
 *          everything except its own adapter — and promotion to 7 means
 *          giving `put` a type only the card mirror's setter inhabits
 * @why `load()` ran `replace(tool, emptyResults(tool))` for every tool with no
 *      file on the card — the normal state of a tool nobody has measured — and
 *      that replaced the WHOLE entry. A sweep matrix built and not yet saved
 *      was destroyed by the Reload link on the same screen, and because Save's
 *      gate reads the matrix, the loss showed up as a permanently dead button
 *      rather than as lost work (GitHub #100, reported during UAT as "save is
 *      not working for sweep, ghosted"). The file being absent said nothing
 *      whatever about what was in memory, and the old shape could not tell the
 *      two apart because it stored them in the same place
 * @limit the residue is the one-line adapter `load` passes as `put`, which is
 *        written inside the factory where both setters are nameable. It
 *        forwards and does nothing else, and every branch of the load path is
 *        pinned against it in test/shaping-results.test.ts — that is a
 *        BACKSTOP for those two lines, not the mechanism for the invariant,
 *        exactly as the `as VerifiedCandidate` residue is above
 */
import { type Accessor, batch, createSignal } from "solid-js";
import { createStore, unwrap } from "solid-js/store";
import { type ConnectorReads, type ConnectorWrites, FileNotFoundError } from "@dwc-ng/connector";
import { newPeaks, type Artefact } from "./engine/artefact.ts";
import type { Fingerprint } from "./engine/fit.ts";
import type { Candidate } from "./engine/rank.ts";
import type { ShaperSpec } from "./engine/shapers.ts";
import type { SweepMatrix } from "./engine/sweep.ts";
import { emptyResults, type Measurement, parentDirs, RESULTS_PATH, type ToolResults } from "./results.ts";

/**
 * The results-file codec, fetched the first time a file is actually read or
 * written and shared by both callers thereafter.
 *
 * DYNAMIC, and this is the one place in the app that may say so. The parser and
 * the serializer are ~3 KB of hostile-input validation that runs exactly twice
 * per tool per session — once inside `load`, once inside `save` — and both of
 * those were already awaiting a round trip to the board. Statically imported
 * they rode on every cold load instead, for screens that never touch a results
 * file; see the header of resultsCodec.ts for the measurement that found it.
 *
 * A rejected fetch clears the memo rather than being cached forever: a codec
 * that failed to load once because the connection dropped must not make every
 * later load fail with a stale rejection.
 */
type ResultsCodec = typeof import("./resultsCodec.ts");
let codec: Promise<ResultsCodec> | null = null;
const resultsCodec = (): Promise<ResultsCodec> =>
	(codec ??= import("./resultsCodec.ts").catch((e: unknown) => {
		codec = null;
		throw e;
	}));

// Declared, never exported, and with no runtime value: the brand exists only
// in the type system, which is exactly where the guarantee is needed.
declare const __verified: unique symbol;

export type VerifiedCandidate = Candidate & {
	readonly [__verified]: true;
	/** Post-shaping peak as a fraction of the baseline peak, per axis. 0 = the ring is gone. */
	readonly measured: { X?: number; Y?: number };
	readonly artefacts: readonly Artefact[];
	/**
	 * Axes the artefact check could not judge, because the baseline has no mode
	 * on them.
	 *
	 * NOT the same as "no artefacts", and kept apart from it for the reason the
	 * whole findings layer exists: an empty artefact list on an unjudged axis
	 * means nothing was checked, and a card that showed it as a clean result
	 * would be recommending a shaper on the strength of a test that did not run.
	 */
	readonly unjudged: readonly ("X" | "Y")[];
	/** The fingerprint measured WITH the shaper on — the evidence for `measured`. */
	readonly fingerprint: Fingerprint;
};

/**
 * The sole producer of a VerifiedCandidate: compare a fingerprint measured with
 * the shaper applied against the machine's baseline.
 *
 * Everything it reports is derived here rather than accepted from a caller —
 * `measured` from the two peak amplitudes, `artefacts` from newPeaks — so there
 * is no field a caller could pre-fill with a flattering number.
 */
export function verifyAnalysis(baseline: Fingerprint, candidate: Candidate, measuredFingerprint: Fingerprint): VerifiedCandidate {
	const measured: { X?: number; Y?: number } = {};
	for (const axis of ["X", "Y"] as const) {
		const before = baseline[axis];
		// An axis that never rang has no ratio to report; reporting 0 there
		// would read as "the shaper fixed it".
		if (before === null || !(before.peakG > 0)) continue;
		const after = measuredFingerprint[axis];
		measured[axis] = after === null ? 0 : after.peakG / before.peakG;
	}
	// Typed as "a VerifiedCandidate minus the brand", so the assertion below
	// adds the brand and nothing else: a field that drifts out of shape is a
	// compile error here rather than something the cast papers over.
	const analysed: Omit<VerifiedCandidate, typeof __verified> = {
		...candidate,
		measured,
		...(() => {
			const report = newPeaks(baseline, measuredFingerprint);
			return { artefacts: report.artefacts, unjudged: report.unjudged };
		})(),
		fingerprint: measuredFingerprint,
	};
	return analysed as VerifiedCandidate;
}

/**
 * What is applied to a tool, as far as this page can know.
 *
 * This is the results file's RECORD, not the machine. The shaper the board is
 * running now is the board's own `move.shaping`, and the status card's Applied row
 * reads that alone (shaping/shapingOff.ts; Gabe, 2026-12-09: "the file
 * shouldn't be the source, the state of the machine should be the source").
 *
 * `unread` is NOT `known` with nothing in it, and the two are separate arms
 * so that no reader can take one for the other: until the card's file has been
 * read for a tool, "no applied shaper" is a statement about this page's
 * memory and says nothing about the record. A fact recorded here
 * (`setApplied`) is `known` whatever the card has or has not said: this page
 * watched it happen.
 */
export type AppliedReading =
	| { readonly kind: "unread" }
	| { readonly kind: "known"; readonly applied: ShaperSpec | null };

const UNREAD: AppliedReading = { kind: "unread" };

export type ShapingStore = {
	/**
	 * A tool's results as this session knows them: its unsaved work if it has
	 * any, otherwise the card's own file, otherwise the never-measured state.
	 *
	 * ONE value derived from the two containers rather than a third copy kept
	 * alongside them — a screen reading this and a screen reading the store
	 * cannot come to different conclusions about whether a sweep exists.
	 * Reactive: it reads the store proxies, so it tracks under a Solid effect
	 * exactly as an indexed read did.
	 */
	resultsFor(tool: number): ToolResults;
	/**
	 * What is applied to a tool, or that the card has not been read for it
	 * yet. The ONE reading of that fact: `resultsFor(tool).applied` is derived
	 * from it, so two cards showing the record cannot come to different
	 * conclusions.
	 */
	applied(tool: number): AppliedReading;
	/** True while this tool holds anything the results file does not have yet:
	 *  unsaved work, or a change to the machine not yet written down. */
	unsaved(tool: number): boolean;
	readonly loading: Accessor<boolean>;
	/**
	 * Empty unless some tool's results file could not be read, or is not one
	 * this build understands. DERIVED from what each read came back as, not a
	 * sentence somebody set: it stands for as long as the read does, whatever
	 * other tools load meanwhile, and it is also the screen's notice that
	 * nothing is being written to that file (`a-write-follows-a-read`).
	 */
	readonly error: Accessor<string>;
	load(tool: number): Promise<void>;
	/**
	 * Write the tool's unsaved work over its file. Rejects with
	 * `ResultsWriteRefused`, having written nothing, when the file could not
	 * be read first.
	 */
	save(tool: number): Promise<void>;
	/**
	 * Let go of every tool's unsaved work, at once. What the card's files said
	 * is untouched, and nothing is read or written: afterwards `resultsFor` is
	 * the card's copy again, exactly as it was last loaded or saved.
	 *
	 * For the screen's RESET (Gabe, 2026-12-09, #278: "unsaved results all
	 * cleared. Saved files on the SD card are kept"). A save already in flight
	 * is not undone by it: `save` took what it writes before its first await.
	 *
	 * NOT dropped: what `setApplied` recorded. That is not work this session
	 * produced, it is a change the machine already took, and it stays until a
	 * save has put it on the card.
	 */
	discardUnsaved(): void;
	/**
	 * A whole measurement in one act: the fingerprint, the captures it was
	 * aggregated from, and where they came from — replacing whatever the tool
	 * had.
	 *
	 * ONE argument, and it is the whole point rather than an ergonomic. This
	 * used to sit beside `setFingerprint(tool, fp | null)` and
	 * `addCapture(tool, one)`, which between them could put a fingerprint in
	 * the store with nobody's captures under it, captures under no fingerprint,
	 * and — once #57 gave a measurement an origin — numbers with no origin at
	 * all. Neither had a caller outside the tests. They are gone, and
	 * `Measurement` being one value is what makes their absence permanent: this
	 * is the only door, and it does not open without a provenance.
	 *
	 * Captures REPLACE rather than append: a fingerprint run is the tool's
	 * measurement, not an addition to a previous one.
	 */
	setMeasurement(tool: number, measurement: Measurement): void;
	setSweep(tool: number, sweep: SweepMatrix | null): void;
	setCandidates(tool: number, candidates: readonly Candidate[]): void;
	addVerified(tool: number, verified: VerifiedCandidate): void;
	/**
	 * Record what is on the MACHINE for this tool. Unlike every setter above,
	 * this survives `discardUnsaved`: it is retired only by a save that wrote
	 * it (`a-board-fact-outlives-a-discard`, below).
	 */
	setApplied(tool: number, applied: ShaperSpec | null): void;
	/**
	 * Put what `setApplied` recorded onto the card, and nothing else: the
	 * card's own file with its `applied` replaced. Unsaved work is not
	 * written and stays unsaved.
	 *
	 * For a fact whose own save did not land: `load` calls this when it
	 * finds one still recorded. No run calls it — a Measure or a Sweep that
	 * switches shaping off writes nothing here, because the Applied row for that
	 * reads the board (#258).
	 * Rejects with `ResultsWriteRefused`, having written nothing, when the
	 * file could not be read first, and rejects when the upload did. Either
	 * way the fact stays recorded here, and the next `load` or `save` writes
	 * it.
	 */
	saveApplied(tool: number): Promise<void>;
};

/** The connector surface this store needs: reads, plus the two writes that put
 *  the file on the card — the upload, and the directory it has to land in. */
export type ResultsConnector = ConnectorReads & Pick<ConnectorWrites, "upload" | "mkdir">;

/**
 * What reading a tool's results file came back as.
 *
 * FOUR arms, because they are four different facts and the old shape had one
 * value for three of them: an empty `ToolResults` stood for "there is no
 * file", for "the transfer failed" and for "there is a file this build cannot
 * read". A writer handed that value could not tell a card with nothing to
 * lose from a card whose contents this page had simply not seen.
 */
type CardRead =
	/** The file, parsed. */
	| { readonly kind: "file"; readonly results: ToolResults }
	/** The card answered that there is no such file. Nothing to lose. */
	| { readonly kind: "absent" }
	/** There IS a file, and it is not one this build understands. */
	| { readonly kind: "foreign" }
	/** The read did not happen: a failed transfer, or a reader that did not load. */
	| { readonly kind: "failed"; readonly why: string };

/** A read that says what is on the card. The only thing a write may follow. */
type Readable = Extract<CardRead, { kind: "file" | "absent" }>;

const readable = (read: CardRead | undefined): read is Readable =>
	read !== undefined && (read.kind === "file" || read.kind === "absent");

/** What the session has built and not written: the fields it set, and no
 *  others. NOT a whole record — see `a-write-follows-a-read`. */
type SessionWork = Partial<Pick<ToolResults, "measurement" | "sweep" | "candidates" | "verified">>;

// Declared, never exported, no runtime value: see `__verified` above.
declare const __cardTurn: unique symbol;
/** Proof of holding the card's turn: see `the-card-mirror-changes-only-in-a-turn`. */
type CardTurn = { readonly [__cardTurn]: true };

declare const __overARead: unique symbol;
/** A file's next contents, built over a read of that file. */
type Written = ToolResults & { readonly [__overARead]: true };

/**
 * The sole producer of what may be uploaded: the card's own contents, with the
 * session's fields and the machine's fact laid over them.
 *
 * It takes a `Readable`, so there is no call that builds a file's contents
 * over a read that failed — the argument does not have the type.
 */
function over(tool: number, read: Readable, work: SessionWork | undefined, fact: { readonly applied: ShaperSpec | null } | undefined): Written {
	const onCard = read.kind === "file" ? read.results : emptyResults(tool);
	const next: ToolResults = { ...onCard, ...work, applied: fact === undefined ? onCard.applied : fact.applied };
	return next as Written;
}

/** Why a write to a results file wrote nothing. The message completes
 *  "could not write <path>: …" and is for the operator, as it stands. */
export class ResultsWriteRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ResultsWriteRefused";
	}
}

/** The screen's sentence for a read that leaves the file unwritable, or "". */
function readSentence(tool: number, read: CardRead | undefined): string {
	if (read === undefined || readable(read)) return "";
	const path = RESULTS_PATH(tool);
	return read.kind === "failed"
		? `${path} could not be read: ${read.why}. Nothing is written to it until it reads; RELOAD reads it again.`
		: `${path} is not a shaping results file this build understands. Nothing is written over it.`;
}

/**
 * Read one tool's results file and hand what the card said to `put`.
 *
 * MODULE LEVEL, outside createShapingStore's closure, and the placement is the
 * mechanism for absence-of-a-file-is-not-evidence-about-memory rather than a
 * preference about file layout. Everything this function can write, it was
 * handed: `put`, which addresses the card mirror. The setter for unsaved work
 * is a `const` inside the factory below and does not exist as a name here, so
 * the write that caused GitHub #100 is not something a later edit to this
 * function can express.
 *
 * Every way a read can end is its own arm of `CardRead`, and the two that
 * used to be folded together are the ones that mean opposite things: a
 * connector's `FileNotFoundError` is the card saying "no such file" — the
 * normal state of an unmeasured tool, with nothing to lose — and any other
 * rejection is a transfer that did not happen, which says nothing about the
 * card at all (#258: read as "no file", it let a write replace a real one).
 */
async function loadFromCard(conn: ResultsConnector, tool: number, put: (read: CardRead) => void): Promise<void> {
	let parseResults: ResultsCodec["parseResults"];
	try {
		({ parseResults } = await resultsCodec());
	} catch {
		// This deployment is incomplete, which is never normal — and folded
		// into "no file" it would report every tool on the machine as never
		// measured over a card that may hold a full session.
		put({ kind: "failed", why: "this build's results-file reader did not load" });
		return;
	}
	let text: string;
	try {
		text = await conn.download(RESULTS_PATH(tool));
	} catch (err) {
		put(err instanceof FileNotFoundError
			? { kind: "absent" }
			: { kind: "failed", why: err instanceof Error ? err.message : String(err) });
		return;
	}
	let parsed: ToolResults | null;
	try {
		parsed = parseResults(text);
	} catch {
		// A parser that threw on hostile text is the same outcome for the
		// operator as one that returned null, and it must not be reported as
		// "no file": the file is right there and this build cannot read it.
		parsed = null;
	}
	// A file that is there and is not one we can read is said so on the
	// screen (`readSentence`): silently showing "never measured" would invite
	// the operator to re-run a session they already have on disk.
	put(parsed === null ? { kind: "foreign" } : { kind: "file", results: parsed });
}

export function createShapingStore(conn: ResultsConnector): ShapingStore {
	// TWO containers, and the split is the invariant declared at the top of
	// this file rather than an implementation detail.
	//
	// `cards` mirrors the results file: written by a load, and by a save at the
	// moment the upload succeeded and the two are known equal. `staged` holds
	// what this session produced and has not written: every setter below, and
	// nothing else. Because "what came off the card" and "what the operator
	// built" are no longer the same object, replacing one of them is no longer
	// a way of destroying the other — which is exactly what a load did before.
	//
	// An absent key means different things in the two, and both are the honest
	// reading: absent from `cards` is "the card has not been read for this
	// tool", absent from `staged` is "memory and card agree".
	//
	// The mirror's own setter is not a name in this factory: it is closed
	// inside the function below, and `setCards` — which takes a `CardTurn`,
	// see `the-card-mirror-changes-only-in-a-turn` — is the only way in.
	const [cards, setCards] = ((): readonly [Record<number, CardRead | undefined>, (turn: CardTurn, tool: number, read: CardRead) => void] => {
		const [mirror, setMirror] = createStore<Record<number, CardRead | undefined>>({});
		// Replaced, never merged: a store write of an object lays it over the
		// one already there, which would leave one arm's fields under
		// another's kind.
		return [mirror, (_turn, tool, read): void => {
			batch(() => {
				setMirror(tool, undefined);
				setMirror(tool, read);
			});
		}];
	})();
	const [staged, setStaged] = createStore<Record<number, SessionWork | undefined>>({});
	const shown = (tool: number): ToolResults => {
		const read = cards[tool];
		return read !== undefined && read.kind === "file" ? read.results : emptyResults(tool);
	};
	/**
	 * A THIRD container: what is on the machine and not yet on the card.
	 *
	 * @invariant a-board-fact-outlives-a-discard
	 * @rung 6  choke-point — `setApplied` is the one writer of a board fact and
	 *          it writes HERE, not to `staged`. `discardUnsaved` names `staged`
	 *          alone, so the screen's RESET has no statement that reaches this.
	 *          The one thing that retires an entry is `save`, after its upload
	 *          was accepted, and only when the entry is still the one it
	 *          wrote. `resultsFor` lays the fact over whatever else the tool
	 *          holds, so every reader sees it and the next save writes it.
	 *          test/shaping-reset-review.test.ts holds the results upload open
	 *          across a RESET, fails it, and reads the store
	 * @why `applied` was staged like a ranking. RESET drops unsaved work
	 *      (#278), so a RESET between "the board took M593" and "the results
	 *      file was written" dropped it; when that upload then failed, a
	 *      shaper that was on the machine was recorded nowhere. Found in
	 *      review of #278
	 * @debt one field today. A second board fact would need its own member
	 *       here and its own line in `resultsFor`, and nothing makes whoever
	 *       adds it choose this container over `staged` — a new bypass route,
	 *       which is what rung 6 fails to. Promote to 7 by splitting
	 *       `ToolResults` into a session part and a machine part, so a board
	 *       fact has no setter that addresses `staged` at all
	 */
	const [owed, setOwed] = createStore<Record<number, { readonly applied: ShaperSpec | null } | undefined>>({});
	const [loading, setLoading] = createSignal(false);
	const error = (): string => {
		for (const key of Object.keys(cards)) {
			const sentence = readSentence(Number(key), cards[Number(key)]);
			if (sentence !== "") return sentence;
		}
		return "";
	};

	const applied = (tool: number): AppliedReading => {
		const fact = owed[tool];
		if (fact !== undefined) return { kind: "known", applied: fact.applied };
		const read = cards[tool];
		// A read that failed, or a file this build cannot parse, is no more
		// knowledge of what is applied than no read at all.
		if (!readable(read)) return UNREAD;
		return { kind: "known", applied: read.kind === "file" ? read.results.applied : null };
	};

	/**
	 * @invariant applied-is-read-from-one-place
	 * @rung 6  choke-point — `applied` above is the one reading of a tool's
	 *          record: the board-fact container, else the card
	 *          mirror, else UNREAD. `resultsFor` takes its `applied` field from
	 *          that reading, and `staged` has no such field to answer with
	 *          (`SessionWork`). So unsaved work cannot answer for the
	 *          record.
	 *          test/shaping-applied-fact-write.test.ts walks card, unsaved
	 *          work and board fact and compares the two readings at each step
	 * @why a results entry is written whole (`patch`), so unsaved work carries
	 *      a copy of `applied`. Once a board fact could be written to the card
	 *      on its own (`saveApplied`) and retired, that copy was the next thing
	 *      `resultsFor` returned — a record the fact had just replaced, back
	 *      on the screen
	 * @debt the session part is now a type with no `applied` field, which is
	 *       the split `a-board-fact-outlives-a-discard` owed. What is left is
	 *       that `applied` and `resultsFor` are two functions that must agree;
	 *       promote to 7 by returning the reading itself in place of the field
	 */
	const resultsFor = (tool: number): ToolResults => {
		const work = staged[tool];
		if (work === undefined && owed[tool] === undefined) return shown(tool);
		const now = applied(tool);
		return { ...shown(tool), ...work, applied: now.kind === "known" ? now.applied : null };
	};

	// The session's part is written field by field, and only the fields the
	// session set.
	//
	// It used to be a whole record — the card's copy as it stood at the first
	// edit, with the change laid on it. That made unsaved work a second copy of
	// everything on the card, frozen at whatever this page believed then, and
	// a save wrote the copy: built over a read that had failed, it wrote an
	// empty record with one field in it over a real file (#258). A part cannot
	// do that. What it does not name comes from the card at the moment it is
	// read (`resultsFor`) or written (`over`).
	//
	// Each field is still replaced whole. SweepMatrix holds Float64Arrays,
	// which Solid does not treat as wrappable, and a ToolResults is a handful
	// of fields updated at human pace, so finer notification buys nothing.
	const patch = (tool: number, change: (current: ToolResults) => SessionWork): void => {
		setStaged(tool, { ...unwrap(staged)[tool], ...change(unwrap(resultsFor(tool))) });
	};

	/**
	 * One exchange with the card at a time — a read or a write — in the order
	 * they were asked for.
	 *
	 * @invariant the-card-mirror-changes-only-in-a-turn
	 * @rung 7  capability object — `setCards`, the one setter of the card
	 *          mirror that this factory can name, takes a `CardTurn`, whose brand key this module declares
	 *          and never exports. `inTurn` is the one place a `CardTurn` is
	 *          made, and it hands it to a job only when every exchange asked
	 *          for earlier has ended. `load` has no other way to put what it
	 *          read, so its download cannot be out while a write's upload is:
	 *          a read that a write overtook is not a state this module can
	 *          reach. Whatever lands on the mirror was read after every
	 *          earlier write and before every later one
	 * @why `load` ran beside the queue. A download asked for before an upload
	 *      could answer after it, with the file as it was, and replace the
	 *      mirror the write had just set. The next write was built over that
	 *      old copy: it put back the shaper a Measure had switched off, and
	 *      dropped a sweep a save had just written (#258 review; Gabe,
	 *      2026-12-09: "yes, fix it in 258")
	 * @limit the brand is defeated by `as CardTurn`, as every TypeScript brand
	 *        is, and a job that kept its turn in a variable could use it after
	 *        its turn had ended: the type does not expire.
	 *        test/shaping-results-stale-load.test.ts backstops both through a
	 *        card that holds a download open across a write
	 * @note one queue for every tool. A read of T1 waits for a write of T0.
	 *       The board serves very few requests at once, so nothing is lost
	 *
	 * @invariant results-writes-do-not-interleave
	 * @rung 6  choke-point — `upload` is called in `writeFile` alone, and
	 *          `writeFile` is called only from inside `write`'s turn. A writer
	 *          decides what to write when its turn comes, so it reads a card
	 *          mirror every earlier write has already updated, and that no
	 *          read asked for before it can still change
	 *          (`the-card-mirror-changes-only-in-a-turn`)
	 * @why the file is one document and there are two writers of it: a save,
	 *      which writes the session's work, and a board fact, which writes one
	 *      field. Run side by side, the second to land would put back the file
	 *      the first had just replaced
	 * @debt nothing stops a third writer calling `conn.upload` beside these.
	 *       Promote with `results-persist-through-one-writer`'s own debt: a
	 *       branded path only `writeFile` can address
	 */
	let writes: Promise<void> = Promise.resolve();
	const inTurn = (job: (turn: CardTurn) => Promise<void>): Promise<void> => {
		// The one place a turn is made.
		const mine = writes.then(() => job({} as CardTurn));
		writes = mine.catch(() => undefined);
		return mine;
	};
	const writeFile = async (tool: number, content: Written): Promise<void> => {
		const path = RESULTS_PATH(tool);
		// The directory chain first. RRF's rr_upload does not create it and
		// `0:/sys/dwc-ng/shaping/` does not exist on a machine that has
		// never saved one — which is every machine, this being the first
		// writer. Each level is attempted and its rejection ignored,
		// because "already exists" and "parent missing" are the same
		// rejection from this API and only the upload can tell us which
		// mattered: if the chain really is absent the upload fails next
		// line, with the error the operator needs to see.
		for (const dir of parentDirs(path)) {
			await conn.mkdir(dir).catch(() => undefined);
		}
		// No swallow to worry about here: a write reports failure by
		// rejecting, so a writer that did not load surfaces to the operator
		// as a save that did not happen — which is exactly what it is.
		const { serializeResults } = await resultsCodec();
		await conn.upload(path, serializeResults(content));
	};

	/**
	 * Every write to a results file: read it if this page has not, refuse if
	 * that fails, and otherwise write the card's contents with `part` over
	 * them.
	 *
	 * @invariant a-write-follows-a-read
	 * @rung 7  sole-constructor type — `writeFile` takes a `Written`, whose
	 *          brand key this module declares and never exports, and `over` is
	 *          the one function that mints it. `over` takes a `Readable`: the
	 *          `file` and `absent` arms of `CardRead`. A read that failed, a
	 *          file this build cannot parse and a tool never read are not
	 *          assignable to it, so there is no expression in this module that
	 *          uploads contents built over one of them. The narrowing below is
	 *          what makes the call compile, and the refusal is its other branch
	 * @why a failed read was stored as an empty record — the same value as "no
	 *      file" — and unsaved work was a whole record built on it. A dropped
	 *      request at load, then any save, replaced a tool's measurement,
	 *      sweep and ranking with whatever the session had made since. Round 2
	 *      of #258 added a write nobody asks for, which made the exposure
	 *      larger (Gabe, 2026-12-09: "yes, fix it in 258"). The same rule as
	 *      the configuration file's (#198): read, lay the change over what was
	 *      read, and refuse when the read failed
	 * @limit the brand is defeated by `as Written`, as every TypeScript brand
	 *        is. test/shaping-results-read-failed.test.ts backstops the two
	 *        writers through a card that fails its reads
	 * @note a file this build cannot PARSE is refused too. It may be a newer
	 *       build's. Until this change a save wrote over it
	 */
	const write = (tool: number, part: () => { work: SessionWork | undefined; fact: { readonly applied: ShaperSpec | null } | undefined } | null, done: (written: Written) => void): Promise<void> => inTurn(async turn => {
		const asked = part();
		if (asked === null) return;
		// Not read, or the last read failed: read it now, once. A save is
		// then its own retry, and a tool nobody loaded is read before it is
		// written.
		if (!readable(unwrap(cards)[tool])) await loadFromCard(conn, tool, read => setCards(turn, tool, read));
		const read = unwrap(cards)[tool];
		if (!readable(read)) {
			throw new ResultsWriteRefused(read !== undefined && read.kind === "failed"
				? `it could not be read first (${read.why})`
				: "the file there is not one this build understands, and it is not written over");
		}
		const written = over(tool, read, asked.work, asked.fact);
		await writeFile(tool, written);
		batch(() => {
			// Only now, past the upload: this is the one moment the card and
			// memory are known to hold the same thing.
			setCards(turn, tool, { kind: "file", results: written });
			if (asked.fact !== undefined && unwrap(owed)[tool] === asked.fact) setOwed(tool, undefined);
			done(written);
		});
	});

	const saveApplied = (tool: number): Promise<void> => write(
		tool,
		// Read when the turn comes, not when it was asked for: an earlier
		// save in the queue may already have written it.
		() => {
			const fact = unwrap(owed)[tool];
			return fact === undefined ? null : { work: undefined, fact };
		},
		() => undefined,
	);

	return {
		resultsFor,
		applied,
		unsaved: (tool: number): boolean => staged[tool] !== undefined || owed[tool] !== undefined,
		loading,
		error,

		load: async (tool: number): Promise<void> => {
			setLoading(true);
			try {
				// In its turn, like a write: a read that a write overtook
				// would put the file as it was back on the mirror.
				await inTurn(turn => loadFromCard(conn, tool, read => setCards(turn, tool, read)));
			} finally {
				setLoading(false);
			}
			// A board fact recorded before the card was read, or whose write
			// failed, goes onto the file now that this page has seen it. A
			// failure leaves it owed, exactly as before this attempt.
			if (unwrap(owed)[tool] !== undefined) void saveApplied(tool).catch(() => undefined);
		},

		save: (tool: number): Promise<void> => {
			// Taken NOW, before the first await: a RESET while this is in
			// flight discards the session's work and must not undo the save.
			// A copy, because the store keeps writing the object it holds.
			const held = unwrap(staged)[tool];
			const work: SessionWork | undefined = held === undefined ? undefined : { ...held };
			// The board fact this save carries, if any — so that only THIS one
			// is retired, and one recorded while the upload was in flight
			// stays owed.
			const fact = unwrap(owed)[tool];
			return write(tool, () => ({ work, fact }), () => {
				// The one place staged work may be retired. A refused or failed
				// write rejects before this and the work is still there to try
				// again with.
				setStaged(tool, undefined);
			});
		},

		saveApplied,

		discardUnsaved: (): void => {
			// The staged container alone: the card mirror is not named here.
			batch(() => {
				for (const key of Object.keys(unwrap(staged))) setStaged(Number(key), undefined);
			});
		},

		setMeasurement: (tool, measurement): void => {
			// Candidates and verified go with it, and that is the honest
			// behaviour rather than tidiness. A Candidate is a spec SCORED
			// against a fingerprint and a VerifiedCandidate is a comparison
			// AGAINST one; carrying either across a new measurement would
			// silently re-interpret it against a baseline it was never measured
			// with. `applied` stays: it records what is on the machine, which a
			// new measurement does not change.
			patch(tool, () => ({ measurement, candidates: [], verified: [] }));
		},
		setSweep: (tool, sweep): void => {
			patch(tool, () => ({ sweep }));
		},
		setCandidates: (tool, candidates): void => {
			patch(tool, () => ({ candidates: [...candidates] }));
		},
		addVerified: (tool, verified): void => {
			patch(tool, (c) => ({ verified: [...c.verified, verified] }));
		},
		setApplied: (tool, applied): void => {
			// A NEW object each time, never a merge into the last one: a
			// write retires the fact it carried by identity, and one recorded
			// while that write was in flight has to be a different object.
			batch(() => {
				setOwed(tool, undefined);
				setOwed(tool, { applied });
			});
		},
	};
}
