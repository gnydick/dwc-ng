/**
 * #258, round 3: a results file that could not be READ is never written over.
 *
 * Gabe, 2026-12-09: "yes, fix it in 258" — to "Fix the overwrite risk in #258
 * before review and deploy?". The risk: a failed read of a tool's results file
 * was recorded as "no file", and round 2 added a write nobody asks for (the
 * fact that a Measure switched shaping off). A dropped request followed by a
 * Measure then replaced a real file with an empty one.
 *
 * Round 5 took that write out of the run (the warning reads the board). The
 * fact-only write stays for a record whose save did not land, and so do these
 * rules, for it and for the operator's save.
 *
 * The rule, and each line of it has a check here that is shown able to fail:
 *   1. a write goes out only over a file this page has read: a real "not
 *      found" is a read (there is nothing to lose), a failed transfer is not;
 *   2. that holds for the automatic fact write AND for the operator's save;
 *   3. a refused write is said on the screen, and the fact it carried still
 *      stands in the store;
 *   4. once the file can be read again, what was built meanwhile is laid over
 *      the REAL file, not over the empty one this page had assumed.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError, OperationFailedError } from "@dwc-ng/connector";

import { createShapingStore } from "../src/shaping/store.ts";
import { emptyResults, RESULTS_PATH, type ToolResults } from "../src/shaping/results.ts";
import { parseResults, serializeResults } from "../src/shaping/resultsCodec.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { hz, mmPerS } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { SweepMatrix } from "../src/shaping/engine/sweep.ts";
import { candidateFor } from "../src/shaping/engine/rank.ts";
import { measuredUnder, prototypeFingerprint, stubShapingBase } from "./helpers/shaping.ts";

const SPEC: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };
const PATH = RESULTS_PATH(0);

const sweepFixture = (): SweepMatrix => ({
	speeds: [mmPerS(100), mmPerS(200)],
	freqs: Float64Array.from([0, 1, 2]),
	amps: Float64Array.from([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
	fullStepHz: [hz(500), hz(1000)],
	maxHz: 2,
});

/** What the card holds for T0: a measurement, its ranking and an applied
 *  shaper, all saved. No sweep: that is what these tests build and save. */
const saved = (): ToolResults => {
	const fingerprint = prototypeFingerprint();
	return {
		...emptyResults(0),
		measurement: { fingerprint, captures: [], provenance: measuredUnder() },
		candidates: [candidateFor(SPEC, fingerprint)],
		applied: SPEC,
	};
};

/**
 * A card that answers the way both connectors do: a file that is not there is
 * `FileNotFoundError`, and a transfer that failed is something else.
 */
function card() {
	const files = new Map<string, string>();
	const uploads: string[] = [];
	let broken = false;
	const connector = {
		sendCode: async (): Promise<string> => "",
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			if (broken) throw new OperationFailedError(`rr_download?name=${path}: HTTP 503`);
			const text = files.get(path);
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
		/** Every download fails as a transfer, not as a missing file. */
		breakReads: (yes: boolean): void => { broken = yes; },
		on: (): ToolResults => parseResults(files.get(PATH)!)!,
	};
}

/** A card with T0's saved file on it. */
function cardWithFile() {
	const c = card();
	c.files.set(PATH, serializeResults(saved()));
	return c;
}

async function turns(n = 200): Promise<void> {
	for (let i = 0; i < n; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
}

/**
 * Record that the tool's results record holds no shaper, and ask for the
 * fact-only write — what the store's `load` does for a record whose own save
 * did not land. No run does this any more (#258 round 5: the warning reads the
 * board), so the test states it directly: the subject here is the WRITE's
 * rules.
 */
const factWrite = (svc: ReturnType<typeof shapingService>): void => {
	svc.store.setApplied(0, null);
	void svc.store.saveApplied(0).catch(() => undefined);
};

/* ------------------------------------------------- 1. the automatic write */

test("a failed read, then a fact write: the results file is NOT written, the screen says so, and the fact stands", async () => {
	await createRoot(async dispose => {
		const c = cardWithFile();
		const before = c.files.get(PATH);
		c.breakReads(true);
		const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
		await svc.store.load(0);

		factWrite(svc);
		await turns();

		assert.deepEqual(c.uploads, [], "nothing may be written over a file this page could not read");
		assert.equal(c.files.get(PATH), before);
		assert.deepEqual(svc.store.applied(0), { kind: "known", applied: null }, "the fact is known whatever the card said");
		assert.match(svc.store.error(), /tool0\.json/, "the operator is told which file");
		assert.match(svc.store.error(), /not written|could not be read/i);
		dispose();
	});
});

test("positive control: a real 'not found', then a fact write on a tool this page recorded a shaper for, DOES write", async () => {
	await createRoot(async dispose => {
		const c = card();
		const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
		await svc.store.load(0);
		await svc.applyShaper(0, SPEC, "send");
		c.uploads.length = 0;
		factWrite(svc);
		await turns();
		assert.deepEqual(c.uploads, [PATH], "this fixture sees a write when one is allowed");
		assert.equal(c.on().applied, null);
		assert.equal(svc.store.error(), "");
		dispose();
	});
});

/* --------------------------------------------------- 2. the operator's save */

test("a failed read, then a save: refused, with a sentence for the operator, and the file is untouched", async () => {
	const c = cardWithFile();
	const before = c.files.get(PATH);
	c.breakReads(true);
	const store = createShapingStore(c.connector);
	await store.load(0);
	store.setSweep(0, sweepFixture());

	await assert.rejects(store.save(0), /could not be read/);

	assert.deepEqual(c.uploads, []);
	assert.equal(c.files.get(PATH), before);
	assert.equal(store.unsaved(0), true, "the work is still here to save");
	assert.match(store.error(), /tool0\.json/);
});

test("positive control: the same save on a tool with no file writes it", async () => {
	const c = card();
	const store = createShapingStore(c.connector);
	await store.load(0);
	store.setSweep(0, sweepFixture());
	await store.save(0);
	assert.deepEqual(c.uploads, [PATH]);
	assert.notEqual(c.on().sweep, null);
});

test("a save on a tool this page never read reads the file first, and lays the work over it", async () => {
	const c = cardWithFile();
	const store = createShapingStore(c.connector);
	store.setSweep(0, sweepFixture());
	await store.save(0);
	const after = c.on();
	assert.notEqual(after.sweep, null, "the work was written");
	assert.deepEqual(after.applied, SPEC, "over the file that was there");
	assert.equal(after.candidates.length, 1, "whose ranking nobody asked to remove");
	assert.notEqual(after.measurement, null, "nor its measurement");
});

/* ------------------------------------------------------- 3. what is shown */

test("a failed read is not an empty record, and the screen says the file could not be read", async () => {
	const c = cardWithFile();
	c.breakReads(true);
	const store = createShapingStore(c.connector);
	await store.load(0);
	assert.deepEqual(store.applied(0), { kind: "unread" });
	assert.match(store.error(), /tool0\.json could not be read/);
});

test("the sentence for one tool's failed read is still there after another tool loads cleanly", async () => {
	const c = cardWithFile();
	c.breakReads(true);
	const store = createShapingStore(c.connector);
	await store.load(0);
	c.breakReads(false);
	await store.load(1);
	assert.match(store.error(), /tool0\.json could not be read/, "T1 loading is not news about T0's file");
});

/* --------------------------------------------------------- 4. the recovery */

test("the file reads again: the owed fact goes onto the REAL file, and the sentence clears", async () => {
	await createRoot(async dispose => {
		const c = cardWithFile();
		c.breakReads(true);
		const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
		await svc.store.load(0);
		factWrite(svc);
		await turns();
		assert.deepEqual(c.uploads, [], "the fixture: refused while unread");

		c.breakReads(false);
		await svc.store.load(0);
		await turns();

		assert.deepEqual(c.uploads, [PATH]);
		assert.equal(c.on().applied, null, "the fact is on the card");
		assert.equal(c.on().candidates.length, 1, "and the saved ranking is still in the file");
		assert.equal(svc.store.error(), "");
		dispose();
	});
});

test("work built while the file was unreadable is saved over the real file once it reads, not over an empty one", async () => {
	const c = cardWithFile();
	c.breakReads(true);
	const store = createShapingStore(c.connector);
	await store.load(0);
	store.setSweep(0, sweepFixture());
	assert.equal(store.resultsFor(0).candidates.length, 0, "the fixture: this page has not seen the saved ranking");

	c.breakReads(false);
	await store.save(0);

	const after = c.on();
	assert.notEqual(after.sweep, null);
	assert.equal(after.candidates.length, 1, "the save read the file and kept what it did not change");
	assert.deepEqual(after.applied, SPEC);
	assert.equal(store.resultsFor(0).candidates.length, 1, "and this page now shows it");
	assert.equal(store.unsaved(0), false);
});
