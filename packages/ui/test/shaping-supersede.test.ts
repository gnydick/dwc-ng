/**
 * Late writes on the Shaping screen land nowhere (#254, review of 3af4eee).
 *
 * A RESET, and a newer run, each supersede what was in flight before them. The
 * things in flight are promises this tab cannot take back — a send on the wire,
 * a fit in the worker, an upload — so the property is not "they are cancelled"
 * but "what they write afterwards reaches nothing". One mechanism holds it
 * (util/epoch.ts): every write to the screen's session state takes a lease, and
 * a superseded lease writes nowhere.
 *
 * Every case here drives the REAL service and holds a promise open across the
 * RESET or the new run, then lets it finish.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";
import { shapingService } from "../src/compose/shapingService.ts";
import { motionBusy, type MotionState, stoppedShort } from "../src/shaping/motionRun.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { stubShapingBase } from "./helpers/shaping.ts";

type Held = { readonly what: string; readonly release: (reply?: string) => void; readonly fail: (why: string) => void };

/**
 * A service whose connector holds every send and upload open until the test
 * lets it go, so "RESET arrived while this was on the wire" is a state the test
 * constructs rather than hopes for.
 */
function heldService() {
	const base = stubShapingBase();
	const held: Held[] = [];
	const hold = (what: string): Promise<string> => new Promise<string>((resolve, reject) => {
		held.push({ what, release: (reply = "") => resolve(reply), fail: why => reject(new Error(why)) });
	});
	const connector = {
		sendCode: (code: string) => hold(String(code)),
		upload: (path: string) => hold(`upload ${path}`).then(() => undefined),
		// A results file is read before it is written (shaping/store.ts
		// `a-write-follows-a-read`). On this card there is none, and the card
		// says so at once: these tests are about the sends and uploads a
		// RESET arrives during, and a tool with no file is what they model.
		download: (path: string) => (path.includes("/dwc-ng/shaping/") ? Promise.reject(new FileNotFoundError(path)) : hold(`download ${path}`)),
		mkdir: async () => undefined,
	} as unknown as Connector;
	const om = { om: { boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return { held, base: { ...base, connector, om } };
}

/**
 * The same machine, connected: a one-tool board, so the service's own reads
 * of the card (the tool's macro, #286) go out and are held like the rest.
 */
function connected(base: ReturnType<typeof heldService>["base"]): ReturnType<typeof heldService>["base"] {
	const om = { om: { tools: [{ number: 0 }], boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return { ...base, connected: () => true, om };
}

/** Let every promise chain already resolved run to its end. */
const settle = async (): Promise<void> => {
	// A macrotask turn drains every microtask queued before it, however long
	// the chain of awaits behind a released promise is.
	for (let i = 0; i < 3; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
};

const RUNNING: MotionState = { kind: "running", run: "measure", step: 3, steps: 8, label: "X+ pass 1", captured: 1, expected: 4 };
const FITTING: MotionState = { kind: "fitting", run: "measure", done: 12, total: 12 };
const ZVD: ShaperSpec = { type: "zvd", F: 40 as never, S: 0.1 };

/* ------------------------------------------------ 1. ABORT frees the slot */

const EVERY_STATE: readonly MotionState[] = [
	{ kind: "idle" },
	{ kind: "planning", run: "measure" },
	RUNNING,
	{ kind: "restoring", run: "measure", captured: 4, expected: 4 },
	FITTING,
	{ kind: "ended", run: "measure", outcome: { kind: "done" }, captured: 4, expected: 4, touched: true, shaper: "left-off" },
];

test("a stopped run is never still busy, whatever state it was stopped in", () => {
	for (const state of EVERY_STATE) {
		for (const by of ["abort", "reset"] as const) {
			assert.equal(motionBusy(stoppedShort(state, by)), false, `${state.kind} stopped by ${by}`);
		}
	}
});

test("positive control: the states the check above walks do include busy ones", () => {
	assert.deepEqual(EVERY_STATE.filter(motionBusy).map(s => s.kind), ["planning", "running", "restoring", "fitting"]);
});

for (const state of EVERY_STATE.filter(motionBusy)) {
	test(`ABORT while ${state.kind} leaves the slot free: the next run can start`, async () => {
		await createRoot(async dispose => {
			const { held, base } = heldService();
			const svc = shapingService(base);
			svc.beginMotion()!.report(state);
			assert.equal(motionBusy(svc.motion()), true, "the fixture must be busy before the assertion means anything");

			const aborting = svc.abort();

			assert.equal(motionBusy(svc.motion()), false, "free at once, not when the board answers");
			assert.notEqual(svc.beginMotion(), null);
			held[0]!.release();
			await aborting;
			dispose();
		});
	});
}

test("a report from an aborted run does not make the screen busy again", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const slot = svc.beginMotion()!;
		slot.report(RUNNING);
		const aborting = svc.abort();
		slot.report(FITTING);
		assert.equal(motionBusy(svc.motion()), false);
		held[0]!.release();
		await aborting;
		dispose();
	});
});

/* --------------------------------- 2. an aborted run's fit, and a newer run */

test("an aborted run's captures are still fitted while nothing newer has happened", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const slot = svc.beginMotion()!;
		slot.report(RUNNING);
		const aborting = svc.abort();
		held[0]!.release();
		await aborting;

		slot.fitted([], { kind: "baseline" }, null);

		assert.equal(svc.runState().kind, "fitted", "the old Cancel kept what a stopped run had measured, and so does ABORT");
		dispose();
	});
});

test("an aborted run's fit is discarded once a newer run has begun", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const old = svc.beginMotion()!;
		old.report(RUNNING);
		const aborting = svc.abort();
		held[0]!.release();
		await aborting;
		const newer = svc.beginMotion()!;
		newer.report(RUNNING);

		old.fitted([], { kind: "baseline" }, null);
		old.report({ kind: "ended", run: "measure", outcome: { kind: "aborted", by: "abort" }, captured: 1, expected: 4, touched: true, shaper: "not-put-back" });

		assert.equal(svc.runState().kind, "idle", "a superseded run must not write the batch the newer run will fill");
		assert.deepEqual(svc.motion(), RUNNING, "nor the newer run's progress");
		dispose();
	});
});

/* ----------------------------------------- 5. a late ABORT result */

test("an ABORT that answers after a newer run began does not write under that run", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.report(RUNNING);
		const aborting = svc.abort();
		assert.equal(svc.abortState().kind, "sending");
		svc.beginMotion()!.report(RUNNING);
		assert.equal(svc.abortState().kind, "idle", "a new run is a new subject");

		held[0]!.release("ok");
		await aborting;

		assert.equal(svc.abortState().kind, "idle", "the old ABORT's answer belongs to a run that is gone");
		dispose();
	});
});

test("positive control: an ABORT that answers with no newer run does report", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.report(RUNNING);
		const aborting = svc.abort();
		held[0]!.release("ok");
		await aborting;
		assert.deepEqual(svc.abortState(), { kind: "sent", code: "M25.1 S1", reply: "ok" });
		dispose();
	});
});

test("an ABORT that answers after a RESET does not bring its line back", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const aborting = svc.abort();
		svc.reset();
		held[0]!.fail("HTTP 503");
		await aborting;
		assert.equal(svc.abortState().kind, "idle");
		dispose();
	});
});

/* --------------------------------- 3. RESET over a pending apply, save, fit */

test("an apply the board accepts after a RESET writes nothing on the reset screen, and IS recorded in the store and the file", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const applying = svc.applyShaper(0, ZVD, "send");
		await settle();
		assert.equal(svc.applyState().kind, "working");
		assert.equal(held.length, 1, "the M593 is on the wire");

		svc.reset();
		assert.equal(svc.applyState().kind, "idle");
		held[0]!.release();
		await settle();

		assert.equal(svc.applyState().kind, "idle", "neither done nor failed: the screen was reset");
		// But the board TOOK the M593. That happened whatever the screen was
		// doing, so it is recorded: in the store, and in the results file.
		assert.deepEqual(svc.resultsFor(0).applied, ZVD, "the store records the shaper the machine now has");
		assert.equal(held.length, 2, "and the results file is written to match");
		assert.match(held[1]!.what, /^upload /);
		held[1]!.release();
		await applying;
		assert.equal(svc.applyState().kind, "idle", "the record being written does not bring `done` back");
		dispose();
	});
});

test("an apply the board REFUSED after a RESET records nothing: there is no effect to record", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const applying = svc.applyShaper(0, ZVD, "send");
		await settle();
		svc.reset();
		held[0]!.fail("HTTP 503");
		await applying;
		await settle();
		assert.equal(svc.resultsFor(0).applied, null);
		assert.equal(held.length, 1, "no results upload for a shaper that never reached the machine");
		dispose();
	});
});

test("a macro apply: RESET after the tpost upload is accepted — the store matches the file, and the row holds a read made after the upload", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		// Connected: the file is read on load, and again whenever it may have
		// changed (#286). A machine that is not connected holds no reading.
		const svc = shapingService(connected(base));
		await settle();
		// The operator has the tool's macro row open, showing the OLD line.
		svc.toggleMacro(0);
		held[0]!.release('M593 P"none"\n');
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: 'M593 P"none"' }, "the fixture must show the old line first");

		const applying = svc.applyShaper(0, ZVD, "macro");
		held[1]!.release('; tpost0\nM593 P"none"\n');
		await settle();
		assert.match(held[2]!.what, /^upload .*tpost0\.g/, "the rewritten macro is on the wire");

		svc.reset();
		await settle();
		assert.match(held[3]!.what, /^download .*tpost0\.g/, "the fixture: RESET reads the file while the upload is still out");
		held[2]!.release();
		await settle();

		// #278: RESET closed the row, as a fresh load has it. #286: what the
		// row holds is a read of the file, and only one begun after the upload
		// ended. Not the old line, not RESET's read, not the line the app sent.
		assert.equal(svc.macroOpen(0), false);
		assert.equal(svc.macroFor(0).kind, "reading", "the old line is gone and nothing has been read since the write");
		assert.match(held[4]!.what, /^download .*tpost0\.g/, "a read of the file follows the upload");
		held[3]!.release('; tpost0\nM593 P"none"\n');
		await settle();
		assert.equal(svc.macroFor(0).kind, "reading", "RESET's read began before the upload ended, and is not shown");
		held[4]!.release('; tpost0\nM593 P"zvd" F40 S0.1\n');
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: 'M593 P"zvd" F40 S0.1' });
		assert.deepEqual(svc.resultsFor(0).applied, ZVD);
		assert.match(held[5]!.what, /^upload .*tool0\.json/, "and the results file is written to match");
		held[5]!.release();
		await applying;
		await settle();
		assert.equal(svc.applyState().kind, "idle", "the screen stays reset");
		assert.equal(held.length, 6, "and nothing more is asked of the board");
		dispose();
	});
});

test("positive control: a macro apply nobody reset does correct the open macro row", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(connected(base));
		await settle();
		svc.toggleMacro(0);
		held[0]!.release('M593 P"none"\n');
		await settle();
		const applying = svc.applyShaper(0, ZVD, "macro");
		held[1]!.release('; tpost0\nM593 P"none"\n');
		await settle();
		held[2]!.release();
		await settle();
		assert.match(held[3]!.what, /^upload .*tool0\.json/);
		held[3]!.release();
		await applying;
		await settle();
		assert.match(held[4]!.what, /^download .*tpost0\.g/, "the file is read once the apply has ended");
		held[4]!.release('; tpost0\nM593 P"zvd" F40 S0.1\n');
		await settle();
		const line = svc.macroFor(0);
		assert.match(line.kind === "line" ? line.line : "", /^M593 P"zvd" F40/, "the row says what the file now says");
		dispose();
	});
});

test("positive control: with no apply, RESET closes the row and nothing is recorded", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.toggleMacro(0);
		held[0]!.release('M593 P"none"\n');
		await settle();
		svc.reset();
		assert.equal(svc.macroOpen(0), false);
		assert.equal(svc.resultsFor(0).applied, null);
		dispose();
	});
});

test("an apply that FAILS after a RESET does not write its failure either", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const applying = svc.applyShaper(0, ZVD, "send");
		await settle();
		svc.reset();
		held[0]!.fail("HTTP 503");
		await applying;
		await settle();
		assert.equal(svc.applyState().kind, "idle");
		dispose();
	});
});

test("positive control: an apply nobody reset does write how it ended", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const applying = svc.applyShaper(0, ZVD, "send");
		await settle();
		held[0]!.release();
		await settle();
		assert.equal(held.length, 2, "the results upload follows the send");
		held[1]!.release();
		await applying;
		assert.equal(svc.applyState().kind, "done");
		assert.notEqual(svc.resultsFor(0).applied, null);
		dispose();
	});
});

test("a second apply after a RESET is the only one that goes on: the first sends nothing more", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		const first = svc.applyShaper(0, ZVD, "macro");
		assert.match(held[0]!.what, /^download /);
		svc.reset();
		const second = svc.applyShaper(0, ZVD, "send");
		await settle();
		assert.equal(held.length, 2);

		held[0]!.release("; tpost0\n");
		await first;
		await settle();

		assert.equal(held.length, 2, "the first apply's upload never goes out");
		assert.equal(svc.applyState().kind, "working", "and the second apply's state is its own");
		held[1]!.release();
		await settle();
		held[2]!.release();
		await second;
		assert.equal(svc.applyState().kind, "done");
		dispose();
	});
});

test("a save that finishes after a RESET does not write `saved` over the reset state", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		assert.equal(svc.runState().kind, "fitted");
		const saving = svc.saveMeasurement(0);
		assert.equal(svc.runState().kind, "saving");

		await settle();
		assert.match(held[0]!.what, /^upload /, "the results file is on the wire");
		svc.reset();
		assert.equal(svc.runState().kind, "idle");
		held[0]!.release();
		await saving;
		await settle();

		assert.equal(svc.runState().kind, "idle");
		dispose();
	});
});

test("positive control: a save nobody reset does write `saved`", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		const saving = svc.saveMeasurement(0);
		await settle();
		held[0]!.release();
		await saving;
		assert.equal(svc.runState().kind, "saved");
		dispose();
	});
});

test("a save RESET interrupted still leaves the store and the file agreeing, and does not move the screen to that tool", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		assert.equal(svc.tool(), 0);
		const saving = svc.saveMeasurement(1);
		await settle();
		assert.match(held[0]!.what, /^upload .*tool1\.json/);

		svc.reset();
		held[0]!.release();
		await saving;
		await settle();

		assert.notEqual(svc.resultsFor(1).measurement, null, "the file was written with the measurement, so the store keeps it");
		assert.equal(svc.tool(), 0, "following the saved tool is a screen write, and the screen was reset");
		assert.equal(svc.runState().kind, "idle");
		dispose();
	});
});

test("positive control: a save nobody reset does move the screen to the saved tool", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		const saving = svc.saveMeasurement(1);
		await settle();
		held[0]!.release();
		await saving;
		assert.equal(svc.tool(), 1);
		dispose();
	});
});

test("a save the board REFUSED after a RESET writes no failure on the reset screen, and the measurement went with the rest of the unsaved work", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		const saving = svc.saveMeasurement(1);
		await settle();
		svc.reset();
		held[0]!.fail("HTTP 503");
		await saving;
		await settle();
		// #278: RESET dropped every unsaved result, this one included, and the
		// board never took it — so it is on neither the card nor the screen.
		// (A save nobody reset keeps a refused measurement staged to retry:
		// shaping/store.ts, and the positive control below.)
		assert.equal(svc.resultsFor(1).measurement, null);
		assert.equal(svc.store.unsaved(1), false);
		assert.equal(svc.runState().kind, "idle");
		dispose();
	});
});

test("positive control: a save the board refused with nobody resetting says so and keeps the batch to retry", async () => {
	await createRoot(async dispose => {
		const { held, base } = heldService();
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		const saving = svc.saveMeasurement(1);
		await settle();
		held[0]!.fail("HTTP 503");
		await saving;
		assert.equal(svc.runState().kind, "failed");
		assert.notEqual(svc.resultsFor(1).measurement, null, "still staged: the next save sends it");
		dispose();
	});
});
