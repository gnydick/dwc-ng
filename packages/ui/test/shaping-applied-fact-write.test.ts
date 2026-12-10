/**
 * The store's fact-only write (`saveApplied`): the shaper in a tool's results
 * record, put onto its results file without the session's unsaved work.
 *
 * It was added in #258 round 2 so that a Measure's "shaping is off" survived a
 * page reload through the file. Round 5 took the warning off the file (Gabe,
 * 2026-12-09: "the file shouldn't be the source, the state of the machine
 * should be the source"), and no run writes a fact now. The write stays for
 * a record whose own save did not land, which `load` retries, and its rules
 * stay pinned here:
 *   1. the write — the fact alone; unsaved work stays unsaved; a failed write
 *      stays recorded and the next read of the card writes it; a file this
 *      page has not read is never written over;
 *   2. the load — until the card has been read for a tool, its record is
 *      UNREAD, which is not "nothing".
 *
 * That warning is gone since (Gabe, 2026-12-10). What the screen says of the
 * board's shaper is test/shaping-off-follows-the-machine.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { createShapingStore } from "../src/shaping/store.ts";
import { emptyResults, RESULTS_PATH } from "../src/shaping/results.ts";
import { parseResults, serializeResults } from "../src/shaping/resultsCodec.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { SweepMatrix } from "../src/shaping/engine/sweep.ts";
import { mmPerS } from "../src/shaping/engine/units.ts";
import { stubShapingBase } from "./helpers/shaping.ts";

const SPEC: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };

/** A card: files by path, every write that reached it, and a download that
 *  can be held open so a test can look at the screen while the file is still
 *  on its way. */
function card() {
	const files = new Map<string, string>();
	const uploads: string[] = [];
	let gate: Promise<void> = Promise.resolve();
	let failUploads = false;
	const connector = {
		sendCode: async (): Promise<string> => "",
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			await gate;
			const text = files.get(path);
			if (text === undefined) throw new FileNotFoundError(path);
			return text;
		},
		upload: async (path: string, content: Uint8Array | string): Promise<void> => {
			if (failUploads) throw new Error("the card is full");
			uploads.push(path);
			files.set(path, typeof content === "string" ? content : new TextDecoder().decode(content));
		},
	} as unknown as Connector;
	return {
		files,
		uploads,
		connector,
		/** Hold every download until the returned function is called. */
		holdDownloads: (): (() => void) => {
			let release = (): void => undefined;
			gate = new Promise<void>(resolve => { release = resolve; });
			return release;
		},
		failUploads: (yes: boolean): void => { failUploads = yes; },
		applied: (tool: number): ShaperSpec | null | "no file" => {
			const text = files.get(RESULTS_PATH(tool));
			return text === undefined ? "no file" : parseResults(text)!.applied;
		},
	};
}

/** Turns of the event loop until `done`, bounded: the write this waits for is
 *  not awaited by the run that causes it, so there is no promise to hold. */
async function until(done: () => boolean): Promise<void> {
	for (let i = 0; i < 500 && !done(); i++) await new Promise<void>(resolve => { setImmediate(resolve); });
}

/** The service on a card, as a page that has finished reading tool 0's file. */
async function page(c: ReturnType<typeof card>) {
	const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
	await svc.store.load(0);
	return svc;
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

/* ---------------------------------------------------------------- 1. the write */

test("a fact written to the card is what a page loaded afterwards reads", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		assert.deepEqual(c.applied(0), SPEC, "the fixture: the card's file holds a shaper");
		factWrite(first);
		await until(() => c.applied(0) === null);
		const reloaded = await page(c);
		assert.equal(reloaded.resultsFor(0).applied, null);
		dispose();
	});
});

test("the write is the fact alone: a sweep nobody saved stays unsaved, and stays off the card", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		const matrix: SweepMatrix = {
			speeds: [mmPerS(100), mmPerS(200)],
			freqs: Float64Array.from([0, 1, 2]),
			amps: Float64Array.from([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
			fullStepHz: [hz(500), hz(1000)],
			maxHz: 2,
		};
		first.store.setSweep(0, matrix);
		assert.equal(first.store.unsaved(0), true);

		factWrite(first);
		await until(() => c.applied(0) === null);

		assert.equal(parseResults(c.files.get(RESULTS_PATH(0))!)!.sweep, null, "the operator did not ask for the sweep to be written");
		assert.notEqual(first.resultsFor(0).sweep, null, "and it is still here to save");
		assert.equal(first.store.unsaved(0), true);
		assert.equal(first.resultsFor(0).applied, null, "unsaved work does not bring the old shaper back once the fact is on the card");
		dispose();
	});
});

test("a write that failed is still owed: the record stands here, and the next read of the card writes it", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		c.failUploads(true);
		factWrite(first);
		await until(() => false);
		assert.deepEqual(c.applied(0), SPEC, "the fixture: the write did not land");
		assert.equal(first.resultsFor(0).applied, null);
		assert.equal(first.store.unsaved(0), true, "the store says the card does not have it");

		c.failUploads(false);
		await first.store.load(0);
		await until(() => c.applied(0) === null);
		assert.equal(c.applied(0), null);
		dispose();
	});
});

test("a fact recorded before the card was read never writes over a file it has not seen", async () => {
	await createRoot(async dispose => {
		const c = card();
		await (await page(c)).applyShaper(0, SPEC, "send");
		const before = c.files.get(RESULTS_PATH(0));
		c.uploads.length = 0;

		// A new page; its read of the card is still on the way.
		const release = c.holdDownloads();
		const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
		const reading = svc.store.load(0);
		factWrite(svc);
		await until(() => c.uploads.length > 0);
		assert.deepEqual(c.uploads, [], "nothing is written while the file is unread");
		assert.equal(c.files.get(RESULTS_PATH(0)), before);
		assert.deepEqual(svc.store.applied(0), { kind: "known", applied: null }, "the fact is known whatever the card says");

		release();
		await reading;
		await until(() => c.applied(0) === null);
		const after = parseResults(c.files.get(RESULTS_PATH(0))!)!;
		assert.equal(after.applied, null, "once the file is read, the fact goes onto it");
		assert.deepEqual({ ...after, applied: SPEC }, parseResults(before!), "and nothing else in the file changed");
		dispose();
	});
});

/* ----------------------------------------------------------------- 2. the load */

test("until the card is read, the record is UNREAD — not nothing", async () => {
	const c = card();
	c.files.set(RESULTS_PATH(0), serializeResults({ ...emptyResults(0), applied: SPEC }));
	const release = c.holdDownloads();
	const store = createShapingStore(c.connector);
	const reading = store.load(0);

	assert.deepEqual(store.applied(0), { kind: "unread" });

	release();
	await reading;
	assert.deepEqual(store.applied(0), { kind: "known", applied: SPEC });
});

test("positive control: a tool whose card has no file IS known to hold no shaper", async () => {
	const store = createShapingStore(card().connector);
	assert.deepEqual(store.applied(3), { kind: "unread" });
	await store.load(3);
	assert.deepEqual(store.applied(3), { kind: "known", applied: null });
});

test("the record the screen shows and the reading the warning takes are one fact", async () => {
	const c = card();
	c.files.set(RESULTS_PATH(0), serializeResults({ ...emptyResults(0), applied: SPEC }));
	const store = createShapingStore(c.connector);
	await store.load(0);
	const read = (): unknown => {
		const now = store.applied(0);
		return now.kind === "known" ? now.applied : "unread";
	};
	assert.deepEqual(store.resultsFor(0).applied, read());
	store.setCandidates(0, []);
	store.setApplied(0, null);
	assert.deepEqual(store.resultsFor(0).applied, read());
	await store.saveApplied(0);
	assert.equal(read(), null);
	assert.deepEqual(store.resultsFor(0).applied, read(), "unsaved work carries no copy of its own");
});

/* ------------------------------------------------------------------ the card */

test("the status card's RUNNING line takes the board and nothing from the store", () => {
	const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
	assert.match(cards, /const running = \(\): Applied => appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\);/);
	assert.doesNotMatch(cards, /shapingOffText|shapingIsOff/, "the shaping-off warning is gone (Gabe, 2026-12-10)");
	assert.doesNotMatch(cards, /svc\.applied\(/, "the service does not offer the record to the card");
});
