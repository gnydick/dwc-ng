/**
 * Four findings from the review of #278's first commit (4a73283), each a way
 * RESET was not yet what the ruling says: it sends nothing, it leaves a fresh
 * screen, and a change the board took stays recorded.
 *
 * Every test here failed on 4a73283. Each has a positive control beside it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot, createSignal } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";
import { createAccelService } from "../src/compose/accelService.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { boardRef } from "../src/shaping/captures.ts";
import { hz } from "../src/shaping/engine/units.ts";
import { RESULTS_PATH } from "../src/shaping/results.ts";
import { Epoch } from "../src/util/epoch.ts";
import { stubShapingBase } from "./helpers/shaping.ts";
import { modelWith } from "./helpers/shapingMachine.ts";

const src = (rel: string): string => readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");

const settle = async (): Promise<void> => {
	for (let i = 0; i < 5; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
};

const EI2 = { type: "ei2", F: hz(52), S: 0.075 } as const;

/* ------------------------- 1. the accelerometer is not asked by a mount */

const REPLY = "Accelerometer 0 on board 20 type LIS3DH with orientation 41 samples at 1344Hz with 10-bit resolution";

function accelOn(accelByTool: Record<number, string>) {
	const sent: string[] = [];
	const [connected, setConnected] = createSignal(true);
	const base = {
		om: { om: modelWith({ firmware: "3.7.1" }) },
		config: { config: { shaping: { accelByTool } } },
		connector: { sendCode: async (code: unknown): Promise<string> => { sent.push(String(code)); return REPLY; } },
		connected,
	} as unknown as Parameters<typeof createAccelService>[0];
	return { sent, setConnected, svc: createAccelService(base) };
}

test("the accel service asks each configured tool once per connection, however often it is wanted", async () => {
	await createRoot(async dispose => {
		const { sent, svc } = accelOn({ 0: "20.0", 2: "20.0" });
		await settle();
		assert.deepEqual(sent, [], "nothing is asked until a screen wants the reports");

		svc.wantReports();
		await settle();
		assert.equal(sent.length, 2, "positive control: it does ask — once for T0, once for T2");
		assert.notEqual(svc.accelReportFor(0), null);
		assert.notEqual(svc.accelReportFor(2), null);

		// What a RESET does to the Capture card: it is mounted again, on T0.
		svc.wantReports();
		svc.wantReports();
		await settle();
		assert.equal(sent.length, 2, "a second mount asks for nothing");
		dispose();
	});
});

test("a read still in flight is not asked again by a second mount", async () => {
	await createRoot(async dispose => {
		const sent: string[] = [];
		const release: Array<(reply: string) => void> = [];
		const base = {
			om: { om: modelWith({ firmware: "3.7.1" }) },
			config: { config: { shaping: { accelByTool: { 0: "20.0" } } } },
			connector: { sendCode: (code: unknown): Promise<string> => { sent.push(String(code)); return new Promise(resolve => { release.push(resolve); }); } },
			connected: () => true,
		} as unknown as Parameters<typeof createAccelService>[0];
		const svc = createAccelService(base);
		svc.wantReports();
		await settle();
		assert.equal(sent.length, 1);
		assert.equal(svc.accelReportFor(0), null, "the fixture must still be waiting: this is the state 4a73283 re-sent in");
		svc.wantReports();
		await settle();
		assert.equal(sent.length, 1);
		release[0]!(REPLY);
		dispose();
	});
});

test("a new connection is asked again", async () => {
	await createRoot(async dispose => {
		const { sent, svc, setConnected } = accelOn({ 0: "20.0" });
		svc.wantReports();
		await settle();
		setConnected(false);
		await settle();
		setConnected(true);
		await settle();
		assert.equal(sent.length, 2, "it may be a different board");
		dispose();
	});
});

test("no Lab card reads the accelerometer for itself", () => {
	// The Capture card asked from an effect on `svc.tool()`, so a RESET — tool
	// back to T0, card mounted again — could send M955. The card now says it
	// wants the reports; when to ask is the accel service's.
	const cards = src("cards/ShapingCards.tsx");
	assert.doesNotMatch(cards, /\breadAccel\b\s*\(/);
	assert.match(cards, /accel\.wantReports\(\)/);
});

/* --------------------------------- 2. RESET forgets downloaded captures */

function capturesOn() {
	const downloads: string[] = [];
	const base = stubShapingBase();
	const connector = {
		download: async (path: string): Promise<string> => { downloads.push(path); return `bytes ${downloads.length}\n`; },
	} as unknown as Connector;
	return { downloads, base: { ...base, connector } };
}

test("RESET forgets a downloaded capture's bytes, and downloads nothing itself", async () => {
	await createRoot(async dispose => {
		const { downloads, base } = capturesOn();
		const svc = shapingService(base);
		const ref = boardRef("ring_Xp0.csv");
		assert.equal(await svc.loadCapture(ref), "bytes 1\n");
		assert.equal(await svc.loadCapture(ref), "bytes 1\n");
		assert.equal(downloads.length, 1, "positive control: the bytes were cached");

		svc.reset();
		await settle();
		assert.equal(downloads.length, 1, "RESET asks the board for nothing");

		assert.equal(await svc.loadCapture(ref), "bytes 2\n", "a capture re-run under the same name is read again on the next pick");
		dispose();
	});
});

test("a download that answers after RESET is not kept as the file's bytes", async () => {
	await createRoot(async dispose => {
		const base = stubShapingBase();
		const release: Array<(text: string) => void> = [];
		const connector = { download: (): Promise<string> => new Promise(resolve => { release.push(resolve); }) } as unknown as Connector;
		const svc = shapingService({ ...base, connector });
		const ref = boardRef("ring_Xp0.csv");
		const old = svc.loadCapture(ref);
		await settle();
		svc.reset();
		release[0]!("old bytes\n");
		assert.equal(await old, "old bytes\n", "whoever asked still gets an answer");
		const again = svc.loadCapture(ref);
		await settle();
		assert.equal(release.length, 2, "but the reset screen does not believe it: the next pick downloads");
		release[1]!("new bytes\n");
		assert.equal(await again, "new bytes\n");
		dispose();
	});
});

/* ----------------------------------- 3. who may empty the fit cache */

test("the fit cache is emptied by Reload and by RESET, and by nothing else", () => {
	const service = src("compose/shapingService.ts");
	// One statement empties it, together with the bytes the fits came from.
	assert.equal((service.match(/fitCache\.forget\(\)/g) ?? []).length, 1);
	assert.equal((service.match(/loader\.forget\(\)/g) ?? []).length, 1);
	assert.match(service, /const forgetCaptures = \(\): void => \{\s*loader\.forget\(\);\s*fitCache\.forget\(\);\s*\};/);
	// And two gestures reach that statement.
	const callers = service.match(/^\t+(?:session\.held\(forgetCaptures\);|forgetCaptures\(\);)$/gm) ?? [];
	assert.equal(callers.length, 2, "the session's restart, and reload");
	const declared = src("shaping/fitCache.ts");
	assert.doesNotMatch(declared, /@invariant fits-are-dropped-only-by-a-reload/, "that claim stopped being true when RESET became a second caller");
	assert.match(declared, /@invariant fits-are-dropped-only-by-forget/);
});

/* ------------------- 4. a shaper the board took stays recorded */

test("commit tells the screen part whether the change was made", async () => {
	const seen: Array<{ ok: boolean; changed: boolean }> = [];
	const epoch = new Epoch();
	await epoch.commit({
		prepare: () => undefined,
		effect: async () => undefined,
		record: async () => { throw new Error("card full"); },
		screen: (_lease, outcome) => { seen.push({ ok: outcome.ok, changed: outcome.ok || outcome.changed }); },
	});
	await epoch.commit({
		prepare: () => undefined,
		effect: async () => { throw new Error("HTTP 503"); },
		screen: (_lease, outcome) => { seen.push({ ok: outcome.ok, changed: outcome.ok || outcome.changed }); },
	});
	assert.deepEqual(seen, [{ ok: false, changed: true }, { ok: false, changed: false }]);
});

function applyOn() {
	const calls: string[] = [];
	const base = stubShapingBase();
	const connector = {
		sendCode: async (code: string): Promise<string> => { calls.push(String(code)); return ""; },
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => { throw new FileNotFoundError(path); },
		upload: async (path: string): Promise<void> => { calls.push(`upload ${path}`); },
	} as unknown as Connector;
	const om = { om: { boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return { calls, base: { ...base, connector, om } };
}

// These two tests used to hold the results upload open across a RESET: a sent
// shaper was recorded in the results file, and the record had to outlive the
// RESET. The record is gone (Gabe, 2026-12-10, #286: "remove it, the machine
// is the source."), so there is no upload to hold and nothing to outlive.
test("a sent shaper is recorded nowhere on this page: one M593, no results upload, nothing unsaved", async () => {
	await createRoot(async dispose => {
		const { calls, base } = applyOn();
		const svc = shapingService(base);
		await svc.applyShaper(0, EI2, "send");
		await settle();
		assert.equal(calls.filter(c => c.startsWith("M593")).length, 1, "the control: the shaper did reach the board");
		assert.equal(calls.includes(`upload ${RESULTS_PATH(0)}`), false);
		assert.equal(svc.store.unsaved(0), false, "nothing is owed to the card");
		assert.equal("applied" in svc.results(), false);
		dispose();
	});
});

test("RESET after a sent shaper sends nothing to undo it and has nothing to drop", async () => {
	await createRoot(async dispose => {
		const { calls, base } = applyOn();
		const svc = shapingService(base);
		await svc.applyShaper(0, EI2, "send");
		await settle();
		calls.length = 0;
		svc.reset();
		await settle();
		assert.deepEqual(calls.filter(c => c.startsWith("M593") || c.startsWith("upload")), [], "the board keeps the shaper: RESET sends nothing and writes nothing");
		dispose();
	});
});

test("positive control: RESET does still drop unsaved results that are not on the machine", () => {
	createRoot(dispose => {
		const svc = shapingService(stubShapingBase());
		svc.store.setCandidates(0, []);
		assert.equal(svc.store.unsaved(0), true);
		svc.reset();
		assert.equal(svc.store.unsaved(0), false);
		dispose();
	});
});
