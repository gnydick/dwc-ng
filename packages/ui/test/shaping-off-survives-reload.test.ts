/**
 * #258, round 2: the shaping-off warning is true across a page reload, and it
 * does not speak before the card has been read.
 *
 * Gabe, 2026-12-09, on the first build:
 *   · "After an unsaved Measure, a page reload can make the warning disappear.
 *     Fix it in #258?" — "Fix in #258".
 *   · "The warning also shows on a tool that was never measured, whenever the
 *     board has no shaper. Should it?" — "Yes, any tool with no shaper".
 *
 * Two properties, each with a check shown able to fail:
 *   1. the reload — a run that states `M593 P"none"` writes "nothing applied"
 *      to the tool's results file there and then, so a page that reads the
 *      card afterwards warns. A "reload" here is a second service on the same
 *      card: nothing of the first one's memory reaches it;
 *   2. the load — until the card has been read for a tool, what is applied to
 *      it is UNREAD, which is not "nothing", and the predicate does not warn
 *      on it. A tool whose file says a shaper is applied never shows the
 *      warning while its file is still on the way.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { shapingOffUnfinished } from "../src/shaping/shapingOff.ts";
import { createShapingStore } from "../src/shaping/store.ts";
import { emptyResults, RESULTS_PATH } from "../src/shaping/results.ts";
import { parseResults, serializeResults } from "../src/shaping/resultsCodec.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { SweepMatrix } from "../src/shaping/engine/sweep.ts";
import { mmPerS } from "../src/shaping/engine/units.ts";
import { NO_SHAPER, EI2_PRIOR } from "./helpers/shapingMachine.ts";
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

/** Would the status card warn for tool 0, on a board reporting no shaper? */
const warns = (svc: ReturnType<typeof shapingService>): boolean => shapingOffUnfinished(NO_SHAPER, svc.store.applied(0));

/* --------------------------------------------------------------- 1. the reload */

test("a Measure on a tool with a saved shaper: reload the page and the warning is still there", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		assert.deepEqual(c.applied(0), SPEC, "the fixture: the card's file says a shaper is applied");
		assert.equal(warns(first), false, "the control: applied, so no warning");

		// Today's Measure switches shaping off. Nothing is saved by the operator.
		first.beginMotion()!.shaperStated(0, null);
		assert.equal(warns(first), true, "this page warns at once");
		await until(() => c.applied(0) === null);

		// The reload: a page that knows only what the card says.
		const reloaded = await page(c);
		assert.equal(reloaded.resultsFor(0).applied, null, "the card says nothing is applied to T0 any more");
		assert.equal(warns(reloaded), true, "and so the reloaded page warns");
		dispose();
	});
});

test("positive control: a Verify stating its candidate writes nothing, and a reload shows no warning", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		c.uploads.length = 0;
		first.beginMotion()!.shaperStated(0, { type: "ei2", F: hz(52), S: 0.075 });
		await until(() => c.uploads.length > 0);
		assert.deepEqual(c.uploads, [], "a verify puts the prior shaper back: there is no fact to write");
		assert.equal(warns(await page(c)), false);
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

		first.beginMotion()!.shaperStated(0, null);
		await until(() => c.applied(0) === null);

		assert.equal(parseResults(c.files.get(RESULTS_PATH(0))!)!.sweep, null, "the operator did not ask for the sweep to be written");
		assert.notEqual(first.resultsFor(0).sweep, null, "and it is still here to save");
		assert.equal(first.store.unsaved(0), true);
		assert.equal(first.resultsFor(0).applied, null, "unsaved work does not bring the old shaper back once the fact is on the card");
		dispose();
	});
});

test("a write that failed is still owed: this page keeps warning, and the next read of the card writes it", async () => {
	await createRoot(async dispose => {
		const c = card();
		const first = await page(c);
		await first.applyShaper(0, SPEC, "send");
		c.failUploads(true);
		first.beginMotion()!.shaperStated(0, null);
		await until(() => false);
		assert.deepEqual(c.applied(0), SPEC, "the fixture: the write did not land");
		assert.equal(warns(first), true);
		assert.equal(first.store.unsaved(0), true, "the store says the card does not have it");

		c.failUploads(false);
		await first.store.load(0);
		await until(() => c.applied(0) === null);
		assert.equal(c.applied(0), null);
		assert.equal(warns(first), true);
		dispose();
	});
});

test("a run that states the disable before the card was read never writes over a file it has not seen", async () => {
	await createRoot(async dispose => {
		const c = card();
		await (await page(c)).applyShaper(0, SPEC, "send");
		const before = c.files.get(RESULTS_PATH(0));
		c.uploads.length = 0;

		// A new page; its read of the card is still on the way.
		const release = c.holdDownloads();
		const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
		const reading = svc.store.load(0);
		svc.beginMotion()!.shaperStated(0, null);
		await until(() => c.uploads.length > 0);
		assert.deepEqual(c.uploads, [], "nothing is written while the file is unread");
		assert.equal(c.files.get(RESULTS_PATH(0)), before);
		assert.equal(warns(svc), true, "the board fact is known whatever the card says: this run switched shaping off");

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

test("until the card is read, what is applied is UNREAD — and the warning does not speak", async () => {
	const c = card();
	c.files.set(RESULTS_PATH(0), serializeResults({ ...emptyResults(0), applied: SPEC }));
	const release = c.holdDownloads();
	const store = createShapingStore(c.connector);
	const reading = store.load(0);

	assert.deepEqual(store.applied(0), { kind: "unread" });
	assert.equal(shapingOffUnfinished(NO_SHAPER, store.applied(0)), false, "no warning while T0's file is on the way");
	assert.equal(shapingOffUnfinished({ ...NO_SHAPER, type: "" }, store.applied(0)), false, "nor before the board has reported");

	release();
	await reading;
	assert.deepEqual(store.applied(0), { kind: "known", applied: SPEC });
	assert.equal(shapingOffUnfinished(NO_SHAPER, store.applied(0)), false, "the file says a shaper is applied");
});

test("positive control: a tool whose card has no file IS known to have nothing applied, and warns", async () => {
	const store = createShapingStore(card().connector);
	assert.equal(shapingOffUnfinished(NO_SHAPER, store.applied(3)), false, "unread");
	await store.load(3);
	assert.deepEqual(store.applied(3), { kind: "known", applied: null });
	assert.equal(shapingOffUnfinished(NO_SHAPER, store.applied(3)), true, "any tool with no shaper");
	assert.equal(shapingOffUnfinished(EI2_PRIOR, store.applied(3)), false, "the board reporting a shaper clears it");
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

test("the status card takes the warning from the reading, not from the record", () => {
	const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
	assert.match(cards, /const off = \(\): string => shapingOffText\(shapingOffUnfinished\(shaping\(\), svc\.applied\(\)\)\);/);
});
