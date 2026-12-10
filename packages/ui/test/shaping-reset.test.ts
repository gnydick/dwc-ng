/**
 * RESET leaves the Shaping screen as a fresh page load shows it (Gabe,
 * 2026-12-09, #278: "Back to a fresh screen: graphs, selected capture, step
 * checkmarks and unsaved results all cleared. Saved files on the SD card are
 * kept.").
 *
 * Driven through the REAL service factory. Every "RESET clears X" below has a
 * positive control beside it that shows X was really there, because a clear of
 * something that was never set proves nothing.
 *
 * What this file cannot see: the cards' own signals and the charts. There is
 * no DOM harness in this workspace, so that half is read as source below (the
 * loader remounts every body) and measured on the mock.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import type { Connector } from "@dwc-ng/connector";
import { shapingService } from "../src/compose/shapingService.ts";
import { candidateFor } from "../src/shaping/engine/rank.ts";
import { hz, mmPerS } from "../src/shaping/engine/units.ts";
import type { SweepMatrix } from "../src/shaping/engine/sweep.ts";
import { emptyResults, RESULTS_PATH, type ToolResults } from "../src/shaping/results.ts";
import { serializeResults } from "../src/shaping/resultsCodec.ts";
import { createShapingStore } from "../src/shaping/store.ts";
import { measuredUnder, prototypeFingerprint, stubShapingBase } from "./helpers/shaping.ts";

const src = (rel: string): string => readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");

const settle = async (): Promise<void> => {
	for (let i = 0; i < 5; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
};

const EI2 = { type: "ei2", F: hz(52), S: 0.075 } as const;

function sweepFixture(): SweepMatrix {
	return {
		speeds: [mmPerS(100), mmPerS(200)],
		freqs: Float64Array.from([0, 1, 2]),
		amps: Float64Array.from([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]),
		fullStepHz: [hz(500), hz(1000)],
		maxHz: 2,
	};
}

/** What the card holds for T0: a measurement, saved. */
function savedResults(): ToolResults {
	return { ...emptyResults(0), measurement: { fingerprint: prototypeFingerprint(), captures: [], provenance: measuredUnder() } };
}

/** #286: a RESET is followed by one read of the selected tool's macro, so the
 *  screen says what the file holds. It is a read of the card; the machine is
 *  still sent nothing and the card is still written nothing. */
const TPOST_CHECK = "download 0:/sys/tpost0.g";

type Held = { readonly what: string; readonly release: (reply: string) => void };

/**
 * A connected machine whose card holds `tool0.json`, with every call recorded.
 * `list` and the macro download are held open so a test can answer them late.
 */
function machine() {
	const calls: string[] = [];
	const held: Held[] = [];
	const hold = (what: string): Promise<string> => new Promise<string>(resolve => { held.push({ what, release: resolve }); });
	const file = serializeResults(savedResults());
	const connector = {
		sendCode: async (code: string): Promise<string> => { calls.push(code); return ""; },
		upload: async (path: string): Promise<void> => { calls.push(`upload ${path}`); },
		mkdir: async (path: string): Promise<void> => { calls.push(`mkdir ${path}`); },
		download: (path: string): Promise<string> => {
			calls.push(`download ${path}`);
			return path === RESULTS_PATH(0) ? Promise.resolve(file) : hold(`download ${path}`);
		},
		list: (path: string): Promise<unknown> => {
			calls.push(`list ${path}`);
			return hold(`list ${path}`).then(() => [{ name: "ring_Xp0.csv", type: "f", size: 10, date: "2026-12-09T10:00:00" }]);
		},
	} as unknown as Connector;
	const base = stubShapingBase();
	return {
		calls,
		held,
		base: { ...base, connector, connected: () => true, om: { om: { tools: [] } } as unknown as typeof base.om },
	};
}

/** The service on that machine, with the card's file already read. */
async function loadedService() {
	const m = machine();
	const svc = shapingService(m.base);
	await settle();
	assert.notEqual(svc.results().measurement, null, "the fixture must have read the card before any assertion means anything");
	return { ...m, svc };
}

/* ------------------------------------------------- 1. unsaved work goes */

test("RESET drops a batch that is fitted and not saved", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		assert.equal(svc.runState().kind, "fitted", "positive control: the batch was there");
		svc.reset();
		assert.deepEqual(svc.runState(), { kind: "idle" });
		dispose();
	});
});

test("RESET drops a built sweep and a ranking nobody saved, keeps what the card's file says, and sends nothing", async () => {
	await createRoot(async dispose => {
		const { svc, calls } = await loadedService();
		svc.store.setSweep(0, sweepFixture());
		svc.store.setCandidates(0, [candidateFor(EI2, prototypeFingerprint())]);
		assert.equal(svc.store.unsaved(0), true, "positive control: there is unsaved work");
		assert.notEqual(svc.sweepHeld(), null);
		assert.equal(svc.results().candidates.length, 1);
		calls.length = 0;

		svc.reset();
		await settle();

		assert.equal(svc.store.unsaved(0), false);
		assert.equal(svc.sweepHeld(), null, "the sweep was never on the card");
		assert.equal(svc.results().candidates.length, 0, "nor was the ranking");
		assert.deepEqual(svc.results().measurement, savedResults().measurement, "the card's saved measurement is what a fresh load shows");
		assert.deepEqual(calls, [TPOST_CHECK], "no send, no write: the one request is the check of the tool's macro (#286)");
		dispose();
	});
});

test("the store drops unsaved work for every tool and leaves the card's copy alone", async () => {
	const downloads: string[] = [];
	const store = createShapingStore({
		download: async (path: string) => { downloads.push(path); return serializeResults({ ...savedResults(), tool: path === RESULTS_PATH(1) ? 1 : 0 }); },
	} as never);
	await store.load(0);
	await store.load(1);
	store.setSweep(0, sweepFixture());
	store.setCandidates(1, [candidateFor(EI2, prototypeFingerprint())]);
	assert.deepEqual([store.unsaved(0), store.unsaved(1)], [true, true]);
	downloads.length = 0;

	store.discardUnsaved();

	assert.deepEqual([store.unsaved(0), store.unsaved(1)], [false, false]);
	assert.equal(store.resultsFor(0).sweep, null);
	assert.deepEqual(store.resultsFor(1).measurement, savedResults().measurement);
	assert.deepEqual(downloads, []);
});

/* ------------------------------------------------- 2. the selections go */

test("RESET puts the tool, the capture pick and the tapped spec back where a load starts them", async () => {
	await createRoot(async dispose => {
		const { svc } = await loadedService();
		const first = svc.session();
		svc.setTool(3);
		assert.equal(svc.tool(), 3);
		svc.setCapturePick("board:ring_Xp0.csv");
		svc.select(EI2);
		assert.notEqual(svc.specPick(), null, "positive control: a spec was tapped");

		svc.reset();

		assert.equal(svc.tool(), 0);
		assert.equal(svc.capturePick(), null);
		assert.equal(svc.specPick(), null);
		assert.notEqual(svc.session(), first, "the cards are keyed on this: a new value is a new mount");
		dispose();
	});
});

test("RESET forgets the board listing, and a listing that answers afterwards lands nowhere", async () => {
	await createRoot(async dispose => {
		const { svc, held, calls } = await loadedService();
		svc.wantBoard();
		assert.equal(svc.boardState(), "reading");
		calls.length = 0;

		svc.reset();
		assert.equal(svc.boardState(), "unread");
		held.find(h => h.what.startsWith("list "))!.release("");
		await settle();

		assert.equal(svc.boardState(), "unread", "the answer belongs to the screen before the reset");
		assert.equal(svc.board().length, 0);
		assert.deepEqual(calls, [TPOST_CHECK], "no listing was asked for again");
		// And the next gesture really asks again, rather than believing a flag.
		svc.wantBoard();
		assert.deepEqual(calls.filter(c => c.startsWith("list ")).length, 1);
		dispose();
	});
});

test("positive control: a listing nobody reset does arrive", async () => {
	await createRoot(async dispose => {
		const { svc, held } = await loadedService();
		svc.wantBoard();
		held.find(h => h.what.startsWith("list "))!.release("");
		await settle();
		assert.equal(svc.boardState(), "read");
		assert.equal(svc.board().length, 1);
		svc.reset();
		assert.equal(svc.board().length, 0, "and RESET forgets one that had");
		dispose();
	});
});

test("a macro read that answers after RESET still fills what the file says", async () => {
	await createRoot(async dispose => {
		const { svc, held } = await loadedService();
		assert.equal(svc.macroFor(0).kind, "reading");

		svc.reset();
		for (const h of held.filter(h => h.what.startsWith("download "))) h.release('M593 P"ei2" F52 S0.075\n');
		await settle();

		// #286: the read is the card's, and a RESET does not lose it.
		assert.equal(svc.macroFor(0).kind, "line");
		dispose();
	});
});

test("positive control: a macro read nobody reset does fill the reading", async () => {
	await createRoot(async dispose => {
		const { svc, held } = await loadedService();
		for (const h of held.filter(h => h.what.startsWith("download "))) h.release('M593 P"ei2" F52 S0.075\n');
		await settle();
		assert.equal(svc.macroFor(0).kind, "line");
		dispose();
	});
});

test("the service holds no open-or-closed state for a macro row: the row is gone (#286)", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		assert.equal("macroOpen" in svc, false);
		assert.equal("toggleMacro" in svc, false);
		assert.equal("macroFor" in svc, true, "the control: the same check sees what the service does offer");
		dispose();
	});
});

/* ------------------------------- 3. what a dropped run and an old gesture do */

test("a capture a dropped run hands over after RESET is not remembered", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		const slot = svc.beginMotion()!;
		svc.reset();
		slot.remember("0:/sys/accelerometer/ring_Xp0.csv", "0,0,0,0\n", { reason: "below-floor" });
		assert.equal(svc.fits().size, 0);
		dispose();
	});
});

test("positive control: a run nobody reset does remember its captures, and RESET forgets them", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		const slot = svc.beginMotion()!;
		slot.remember("0:/sys/accelerometer/ring_Xp0.csv", "0,0,0,0\n", { reason: "below-floor" });
		assert.equal(svc.fits().size, 1);
		svc.reset();
		assert.equal(svc.fits().size, 0, "a fit on a row is on the screen, and a fresh load has none");
		dispose();
	});
});

test("a file picked before RESET and read after it is not imported", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		const add = svc.beginImport();
		svc.reset();
		assert.equal(add("ring_Xp0.csv", "0,0,0,0\n"), null);
		assert.equal(svc.imports().length, 0);
		dispose();
	});
});

/* ------------------------------------------ 4. where the guarantee is held */

test("the service keeps no state RESET cannot reach: it does not import Solid's own signal or store", () => {
	// Every signal in the service comes from its `Session` — `signal` for state
	// a RESET restores, `kept` for the few that outlive one on purpose — so a
	// new one cannot be added without saying which it is.
	const service = src("compose/shapingService.ts");
	assert.doesNotMatch(service, /\bcreateSignal\b|\bcreateStore\b/);
	assert.match(service, /session\.signal</);
});

test("red check: that scan would see a bare signal if one were written there", () => {
	const withOne = `${src("compose/shapingService.ts")}\nconst [a, setA] = createSignal(0);\n`;
	assert.match(withOne, /\bcreateSignal\b|\bcreateStore\b/);
});

test("every Lab body is mounted through the session scope, so a card's own state cannot outlive a RESET", () => {
	const cards = src("compose/cards.tsx");
	// One loader for all eight bodies, and the scope is inside it.
	const loader = /const lazyShaping = [\s\S]*?\n\n/.exec(cards)?.[0] ?? "";
	assert.match(loader, /ShapingSessionScope/);
	// No body reaches the registry by another route.
	const direct = cards.match(/await import\(\s*"\.\.\/cards\/ShapingCards\.tsx"\s*\)/g) ?? [];
	assert.equal(direct.length, 1, "the loader's own import and no other");
	const scope = src("cards/ShapingCards.tsx");
	assert.match(scope, /export function ShapingSessionScope[\s\S]{0,400}svc\.session\(\)[\s\S]{0,80}keyed/);
});
