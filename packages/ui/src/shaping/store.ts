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
 *          card file has exactly one reader (load) and one writer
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
import type { ConnectorReads, ConnectorWrites } from "@dwc-ng/connector";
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
 * `unread` is NOT `known` with nothing in it, and the two are separate arms
 * so that no reader can take one for the other: until the card's file has been
 * read for a tool, "no applied shaper" is a statement about this page's
 * memory and says nothing about the machine (#258: the shaping-off warning
 * spoke for a tool whose file, still on its way, said a shaper was applied).
 * A board fact recorded here (`setApplied`) is `known` whatever the card has
 * or has not said: this page watched it happen.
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
	 * from it, so the record a card shows and the warning beside it cannot
	 * come to different conclusions.
	 */
	applied(tool: number): AppliedReading;
	/** True while this tool holds anything the results file does not have yet:
	 *  unsaved work, or a change to the machine not yet written down. */
	unsaved(tool: number): boolean;
	readonly loading: Accessor<boolean>;
	/** Empty unless the card held a file this build could not read. */
	readonly error: Accessor<string>;
	load(tool: number): Promise<void>;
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
	 * For a board change nobody is going to save — a run that switched shaping
	 * off (#258; Gabe, 2026-12-09: the fact must survive a page reload). Does
	 * nothing while the card is unread for the tool: a file this page has not
	 * seen is not one it may write over, and `load` calls this itself once the
	 * file is in. Rejects when the upload did; the fact then stays recorded
	 * here, and the next `load` or `save` writes it.
	 */
	saveApplied(tool: number): Promise<void>;
};

/** The connector surface this store needs: reads, plus the two writes that put
 *  the file on the card — the upload, and the directory it has to land in. */
export type ResultsConnector = ConnectorReads & Pick<ConnectorWrites, "upload" | "mkdir">;

/**
 * Read one tool's results file and hand what the card said to `put`.
 *
 * MODULE LEVEL, outside createShapingStore's closure, and the placement is the
 * mechanism for absence-of-a-file-is-not-evidence-about-memory rather than a
 * preference about file layout. Everything this function can write, it was
 * handed: `put`, which addresses the card mirror, and `report`, which puts a
 * sentence on the screen. The setter for unsaved work is a `const` inside the
 * factory below and does not exist as a name here, so the write that caused
 * GitHub #100 is not something a later edit to this function can express.
 *
 * The reader is fetched FIRST and its failure is reported, because the two
 * failures below it mean opposite things. A download that rejects means "this
 * tool has no file", the normal state of an unmeasured tool, and is
 * deliberately silent; a reader that did not load means this deployment is
 * incomplete, which is never normal — folded together it would report every
 * tool on the machine as never measured over a card that may hold a full
 * session.
 */
async function loadFromCard(
	conn: ResultsConnector,
	tool: number,
	put: (fromCard: ToolResults) => void,
	report: (message: string) => void,
): Promise<void> {
	const path = RESULTS_PATH(tool);
	let parseResults: ResultsCodec["parseResults"];
	try {
		({ parseResults } = await resultsCodec());
	} catch {
		report(`${path} could not be read: this build's results-file reader did not load.`);
		return;
	}
	let text: string;
	try {
		text = await conn.download(path);
	} catch {
		// No file yet, or a transport failure the connector cannot tell apart
		// from one — the connection status strip reports the latter, so this
		// stays quiet rather than crying wolf per tool. The mirror records
		// what the card gave us, which is nothing.
		put(emptyResults(tool));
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
	if (parsed === null) {
		// The card has a file and it is not one we can read. Say so: silently
		// showing "never measured" would invite the operator to re-run a
		// session they already have on disk.
		report(`${path} is not a shaping results file this build understands.`);
		put(emptyResults(tool));
		return;
	}
	put(parsed);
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
	const [cards, setCards] = createStore<Record<number, ToolResults | undefined>>({});
	const [staged, setStaged] = createStore<Record<number, ToolResults | undefined>>({});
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
	const [error, setError] = createSignal("");

	const applied = (tool: number): AppliedReading => {
		const fact = owed[tool];
		if (fact !== undefined) return { kind: "known", applied: fact.applied };
		const card = cards[tool];
		return card === undefined ? UNREAD : { kind: "known", applied: card.applied };
	};

	/**
	 * @invariant applied-is-read-from-one-place
	 * @rung 6  choke-point — `applied` above is the one reading of what is on
	 *          the machine for a tool: the board-fact container, else the card
	 *          mirror, else UNREAD. `resultsFor` takes its `applied` field from
	 *          that reading and never from `staged`, whose copy of the field is
	 *          whatever the record said when the first unsaved edit was made.
	 *          So unsaved work cannot answer for the machine, and the warning's
	 *          predicate (shaping/shapingOff.ts), which takes an
	 *          `AppliedReading` and not a record, cannot be handed a guess: a
	 *          `ToolResults` does not have the type.
	 *          test/shaping-off-survives-reload.test.ts walks card, unsaved
	 *          work and board fact and compares the two readings at each step
	 * @why a results entry is written whole (`patch`), so unsaved work carries
	 *      a copy of `applied`. Once a board fact could be written to the card
	 *      on its own (`saveApplied`) and retired, that copy was the next thing
	 *      `resultsFor` returned — the shaper a Measure had just switched off,
	 *      back on the screen
	 * @debt `staged` still STORES the inert copy; nothing reads it, and nothing
	 *       stops a later reader from doing so. Promote to 7 with the split
	 *       `a-board-fact-outlives-a-discard` already owes: a session part
	 *       with no `applied` field at all
	 */
	const resultsFor = (tool: number): ToolResults => {
		const work = staged[tool];
		const card = cards[tool];
		if (work === undefined && owed[tool] === undefined) return card ?? emptyResults(tool);
		const now = applied(tool);
		return { ...(work ?? card ?? emptyResults(tool)), applied: now.kind === "known" ? now.applied : null };
	};

	// A tool entry is written whole rather than by path.
	//
	// Two reasons, and neither is laziness. SweepMatrix holds Float64Arrays,
	// which Solid does not treat as wrappable, so a key-by-key reconcile of a
	// matrix would walk its numeric indices; and a ToolResults is a handful of
	// fields updated at human pace (one capture every few seconds), so the
	// fine-grained notification a path write buys is worth nothing here while
	// the "which paths are legal" typing it costs is real. Wholesale subtree
	// replacement is the project's merge model anyway.
	//
	// It reads whatever is effective — staged if there is any, the card's copy
	// otherwise — and writes the result to `staged`, so the first edit after a
	// load promotes the card's copy into unsaved work rather than editing a
	// mirror that is supposed to say what the file says.
	const patch = (tool: number, change: (current: ToolResults) => Partial<ToolResults>): void => {
		const current = unwrap(resultsFor(tool));
		setStaged(tool, { ...current, ...change(current) });
	};

	/**
	 * One write to the card at a time, in the order they were asked for.
	 *
	 * @invariant results-writes-do-not-interleave
	 * @rung 6  choke-point — `upload` is called in `writeFile` alone, and
	 *          `writeFile` is called only from inside `inTurn`. A writer that
	 *          decides what to write when its turn comes (`saveApplied`)
	 *          therefore reads a card mirror every earlier write has already
	 *          updated
	 * @why the file is one document and there are now two writers of it: a
	 *      save, which writes everything, and a board fact, which writes the
	 *      card's copy with one field changed. Run side by side, the second
	 *      to land would put back the file the first had just replaced
	 * @debt nothing stops a third writer calling `conn.upload` beside these.
	 *       Promote with `results-persist-through-one-writer`'s own debt: a
	 *       branded path only `writeFile` can address
	 */
	let writes: Promise<void> = Promise.resolve();
	const inTurn = (job: () => Promise<void>): Promise<void> => {
		const mine = writes.then(job);
		writes = mine.catch(() => undefined);
		return mine;
	};
	const writeFile = async (tool: number, content: ToolResults): Promise<void> => {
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

	const saveApplied = (tool: number): Promise<void> => inTurn(async () => {
		// Read when the turn comes, not when it was asked for: an earlier
		// save in the queue has changed what the card holds.
		const fact = unwrap(owed)[tool];
		const card = unwrap(cards)[tool];
		if (fact === undefined || card === undefined) return;
		const written: ToolResults = { ...card, applied: fact.applied };
		await writeFile(tool, written);
		setCards(tool, written);
		if (unwrap(owed)[tool] === fact) setOwed(tool, undefined);
	});

	return {
		resultsFor,
		applied,
		unsaved: (tool: number): boolean => staged[tool] !== undefined || owed[tool] !== undefined,
		loading,
		error,

		load: async (tool: number): Promise<void> => {
			setLoading(true);
			setError("");
			try {
				await loadFromCard(conn, tool, fromCard => setCards(tool, fromCard), setError);
			} finally {
				setLoading(false);
			}
			// A board fact recorded before the card was read, or whose write
			// failed, goes onto the file now that this page has seen it. A
			// failure leaves it owed, exactly as before this attempt.
			if (unwrap(owed)[tool] !== undefined) void saveApplied(tool).catch(() => undefined);
		},

		save: async (tool: number): Promise<void> => {
			const current = unwrap(resultsFor(tool));
			// The board fact this save carries, if any — so that only THIS one
			// is retired below, and one recorded while the upload was in
			// flight stays owed.
			const fact = unwrap(owed)[tool];
			await inTurn(() => writeFile(tool, current));
			// Only now, past the upload: this is the one moment the card and
			// memory are known to hold the same thing, so it is the only place
			// staged work may be retired. A failed upload rejects above and the
			// staged copy is still there to try again with.
			setCards(tool, current);
			setStaged(tool, undefined);
			if (unwrap(owed)[tool] === fact) setOwed(tool, undefined);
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
			setOwed(tool, { applied });
		},
	};
}
