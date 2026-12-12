/**
 * #258, round 4: a read of a results file that was overtaken by a write never
 * becomes what this page believes the card holds.
 *
 * Gabe, 2026-12-09: "yes, fix it in 258" — to "Fix the overwrite risk in #258
 * before review and deploy?". The requirement: no write may replace or drop
 * real data in a tool's results file.
 *
 * The risk: a download asked for BEFORE a write's upload can answer AFTER it,
 * with the file as it was. Laid onto the card mirror, that old copy is what the
 * next write is built over, so the next write puts back what the earlier one
 * replaced and drops what it added.
 *
 * The card here answers a download with the file as it stood when the download
 * was ASKED for, and holds the answer until released — which is what a slow
 * transfer is. The first test shows that the fixture really does that.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { createShapingStore } from "../src/shaping/store.ts";
import { emptyResults, RESULTS_PATH, type ToolResults } from "../src/shaping/results.ts";
import { parseResults, serializeResults } from "../src/shaping/resultsCodec.ts";
import { hz, mmPerS } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { SweepMatrix } from "../src/shaping/engine/sweep.ts";
import { candidateFor } from "../src/shaping/engine/rank.ts";
import { measuredUnder, prototypeFingerprint } from "./helpers/shaping.ts";

const SPEC: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };
const PATH = RESULTS_PATH(0);

const sweepFixture = (): SweepMatrix => ({
	speeds: [mmPerS(100), mmPerS(200)],
	freqs: Float64Array.from([0, 1, 2]),
	amps: Float64Array.from([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
	fullStepHz: [hz(500), hz(1000)],
	maxHz: 2,
});

/** What the card holds for T0: a measurement and its ranking, both saved.
 *  No sweep. */
const saved = (): ToolResults => {
	const fingerprint = prototypeFingerprint();
	return {
		...emptyResults(0),
		measurement: { fingerprint, captures: [], provenance: measuredUnder() },
		candidates: [candidateFor(SPEC, fingerprint)],
	};
};

/** A card with T0's saved file on it, whose downloads can be held open. */
function slowCard() {
	const files = new Map<string, string>([[PATH, serializeResults(saved())]]);
	const uploads: string[] = [];
	let downloadsAsked = 0;
	let held: Array<() => void> | null = null;
	const connector = {
		sendCode: async (): Promise<string> => "",
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			downloadsAsked++;
			// The answer is fixed NOW: the file as the card had it when asked.
			const text = files.get(path);
			if (held !== null) await new Promise<void>(resolve => { held!.push(resolve); });
			if (text === undefined) throw new FileNotFoundError(path);
			return text;
		},
		upload: async (path: string, content: Uint8Array | string): Promise<void> => {
			uploads.push(path);
			files.set(path, typeof content === "string" ? content : new TextDecoder().decode(content));
		},
	} as unknown as Connector;
	return {
		files,
		uploads,
		connector,
		downloadsAsked: (): number => downloadsAsked,
		/** Downloads asked for from now on do not answer until `release`. */
		hold: (): void => { held = []; },
		release: (): void => {
			const waiting = held ?? [];
			held = null;
			for (const go of waiting) go();
		},
		on: (): ToolResults => parseResults(files.get(PATH)!)!,
	};
}

async function turns(n = 200): Promise<void> {
	for (let i = 0; i < n; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
}

test("positive control: a held download answers with the file as it was when asked, not as it is when released", async () => {
	const c = slowCard();
	c.hold();
	const answer = c.connector.download(PATH);
	c.files.set(PATH, serializeResults({ ...saved(), candidates: [] }));
	c.release();
	assert.equal(parseResults(await answer)!.candidates.length, 1, "this fixture can deliver a stale read");
});

// The write in these tests was the store's fact-only write of the `applied`
// record until the record came off the file (#286). A save of one field is the
// same shape of write: one change, laid over the card's copy.
test("a reload overtaken by the save that emptied the ranking: the old ranking is not believed, and the next save does not put it back", async () => {
	await createRoot(async dispose => {
		const c = slowCard();
		const store = createShapingStore(c.connector);
		await store.load(0);
		assert.equal(store.resultsFor(0).candidates.length, 1);

		c.hold();
		const before = c.downloadsAsked();
		const reload = store.load(0);
		await turns();
		assert.equal(c.downloadsAsked(), before + 1, "the reload's download is out, holding the old file");

		store.setCandidates(0, []);
		const emptied = store.save(0);
		await turns();
		c.release();
		await Promise.all([reload, emptied]);
		await turns();

		assert.equal(c.on().candidates.length, 0, "the card says the ranking is empty");
		assert.equal(store.resultsFor(0).candidates.length, 0, "and so does this page, whatever the overtaken read carried");

		// Any later save: it must be built over what the card holds NOW.
		store.setSweep(0, sweepFixture());
		await store.save(0);
		assert.equal(c.on().candidates.length, 0, "a save does not put back the ranking the earlier one emptied");
		assert.notEqual(c.on().sweep, null);
		assert.notEqual(c.on().measurement, null, "and what was on the card is still there");
		dispose();
	});
});

test("a reload overtaken by a save: the next write does not drop what that save put on the card", async () => {
	await createRoot(async dispose => {
		const c = slowCard();
		const store = createShapingStore(c.connector);
		await store.load(0);
		store.setSweep(0, sweepFixture());

		c.hold();
		const reload = store.load(0);
		await turns();
		const save = store.save(0);
		await turns();
		c.release();
		await Promise.all([reload, save]);
		await turns();
		assert.notEqual(c.on().sweep, null, "the save wrote the sweep");
		assert.notEqual(store.resultsFor(0).sweep, null, "and this page still shows it");

		// A second write of one other field, laid over the card's copy.
		store.setCandidates(0, []);
		await store.save(0);
		assert.notEqual(c.on().sweep, null, "the sweep is still in the file");
		assert.equal(c.on().candidates.length, 0);
		dispose();
	});
});

test("a write waits for a read of the same card that was asked for first", async () => {
	await createRoot(async dispose => {
		const c = slowCard();
		const store = createShapingStore(c.connector);
		await store.load(0);

		c.hold();
		const reload = store.load(0);
		await turns();
		store.setCandidates(0, []);
		const write = store.save(0);
		await turns();
		assert.deepEqual(c.uploads, [], "no upload while a read of the card is still out");
		c.release();
		await Promise.all([reload, write]);
		assert.deepEqual(c.uploads, [PATH], "and it goes out once the read is in");
		dispose();
	});
});
