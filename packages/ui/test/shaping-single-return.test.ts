/**
 * #256 — a run returns the head ONCE, at its end, to the position it read
 * FIRST.
 *
 * Owner rulings (Gabe, 2026-12-10): "yes, return to the found position too",
 * and, of the two ways to make a two-part Measure safe, "A for 256": the head
 * returns only once, at the end of the whole run; nothing moves between the
 * two parts; the run keeps the first position it read for the final return.
 *
 * What this replaces returned after EVERY leg. Leg 2 then read the polled
 * object model straight after leg 1's return move, with no wait, and a polled
 * model is behind a machine that has just moved. Two failures came out of that
 * one read:
 *
 *  A. the model still said the machine was busy, so leg 2 was refused and the
 *     second axis was never measured;
 *  B. the model still showed the head where leg 1 ended, so leg 2 took THAT as
 *     the found position and the run parked the head there.
 *
 * Neither was visible until the fake board learned to lag its mirror's
 * position and status behind a move (`FakeOptions.lag`), which is why the
 * first test below is about the fixture and not about the run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { runMotion } from "../src/shaping/runner.ts";
import { SendStop } from "../src/control/machineAbort.ts";
import type { ShapingConfig } from "../src/config/types.ts";
import type { MotionState } from "../src/shaping/motionRun.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { hz } from "../src/shaping/engine/units.ts";
import {
	EI2_PRIOR, TOOLBOARD, axis, fakeBoard, modelWith, testClock,
	type FakeOptions, type ModelOverrides,
} from "./helpers/shapingMachine.ts";

/** One-repeat rings on both axes: X from 120,150 and Y from 150,120. */
const ONE_REP: ShapingConfig = {
	envelope: { x: [50, 250], y: [50, 250] },
	defaults: { distMm: 60, speedMmS: 200, repeats: 1 },
	accelByTool: {},
};

/** Where the head is found: inside the box, and on neither ring. */
const PARK = { x: 80, y: 90 } as const;
const RETURN = "G1 X80 Y90 F12000";
const TO_X_RING = "G1 X120 Y150 F12000";
const TO_Y_RING = "G1 X150 Y120 F12000";
/** Shorter than the capture wait's own poll (250 ms), so the mirror has caught
 *  up by the end of every capture — and is behind straight after a bare move. */
const LAG_MS = 200;
/** The flat per-request budget a travel deadline sits on (SEND_FLOOR_MS). */
const FLOOR_MS = 5000;

const linesOf = (wire: readonly string[]): string[] => wire.flatMap((request) => request.split("\n"));
const isMove = (line: string): boolean => /^G[0-3] /.test(line);

type Over = {
	readonly machine?: ModelOverrides;
	readonly tool?: number;
	/** `false` for an instant mirror; otherwise which halves lag. */
	readonly lag?: false | { readonly status: boolean };
	readonly onSend?: FakeOptions["onSend"];
	/** The config the run reads, given how many captures have been downloaded. */
	readonly cfg?: (downloaded: number) => ShapingConfig;
};

function harness(over: Over = {}) {
	const model = modelWith({ axes: [axis("X", true, PARK.x), axis("Y", true, PARK.y), axis("Z", true, 5)], ...over.machine });
	const clock = testClock();
	const lag = over.lag === false ? undefined : { now: clock.now, ms: LAG_MS, status: over.lag?.status ?? true };
	const fake = fakeBoard(model, { lag, onSend: over.onSend });
	const states: MotionState[] = [];
	const abort = new AbortController();
	return {
		fake, model, states, abort, clock,
		deps: {
			conn: fake.conn,
			om: fake.om,
			cfg: () => (over.cfg === undefined ? ONE_REP : over.cfg(fake.downloaded.length)),
			tool: over.tool ?? 0,
			accel: TOOLBOARD,
			prefix: "t0_ring",
			report: (s: MotionState) => { states.push(s); },
			signal: abort.signal,
			stop: new SendStop(),
			now: clock.now,
			sleep: clock.sleep,
		},
	};
}

const BOTH_AXES = ["t0_ring_Xp0.csv", "t0_ring_Xm0.csv", "t0_ring_Yp0.csv", "t0_ring_Ym0.csv"];

test("the fixture: a lagged mirror is behind the board straight after a move, and catches up", async () => {
	const h = harness();
	await h.fake.conn.sendCode("G1 X200 Y200 F6000" as never);
	assert.deepEqual(h.fake.position(), { x: 200, y: 200 }, "the board moved at once");
	const stale = h.fake.om();
	assert.equal(stale.move.axes.find((a) => a.letter === "X")?.userPosition, PARK.x, "the mirror still shows the old X");
	assert.equal(stale.state.status, "busy", "the mirror still says the machine is working");
	await h.clock.sleep(LAG_MS);
	const fresh = h.fake.om();
	assert.equal(fresh.move.axes.find((a) => a.letter === "X")?.userPosition, 200);
	assert.equal(fresh.state.status, "idle");
});

test("failure A: a Measure on a machine whose status lags still measures BOTH axes", async () => {
	const h = harness();
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(result.captures.map((c) => c.file), BOTH_AXES);
});

test("failure B: a Measure on a machine whose position lags leaves the head where it was FOUND", async () => {
	const h = harness({ lag: { status: false } });
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(h.fake.position(), PARK);
});

test("a Measure returns ONCE, last, and nothing travels to the park between its two legs", async () => {
	const h = harness({ lag: false });
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	const lines = linesOf(h.fake.sent);
	assert.equal(lines.filter((l) => l === RETURN).length, 1, "exactly one return to the found position");
	assert.deepEqual(h.fake.sent.slice(-3), ["G90", RETURN, "M400"]);
	// Each leg still opens with its own arrival at the plan's top speed, and
	// leg 2's is the next travel after leg 1's last capture.
	const travels = lines.filter((l) => isMove(l) && l.endsWith("F12000"));
	assert.equal(travels[0], TO_X_RING);
	assert.ok(lines.indexOf(TO_Y_RING) > lines.lastIndexOf("G1 X120 Y150 F12000"), "leg 2 arrives after leg 1's passes");
	assert.deepEqual(h.fake.position(), PARK);
});

test("the return's deadline is sized from the farthest the LAST leg can be from the park", async () => {
	const h = harness({ lag: false });
	await runMotion({ kind: "measure" }, h.deps);
	// Leg 2 (the Y ring) visits X150 Y120 and X150 Y180, and starts where leg 1
	// ended, X120 Y150. The farthest of those from X80 Y90 is X150 Y180.
	const moveMs = Math.ceil((Math.hypot(70, 90) / 200 + 200 / 3000) * 1000);
	assert.deepEqual(h.fake.deadlines.slice(-3), [FLOOR_MS + moveMs, FLOOR_MS + moveMs, FLOOR_MS + moveMs]);
});

test("leg 2's arrival is timed from where leg 1 ENDED, not from the park", async () => {
	const h = harness({ lag: false });
	await runMotion({ kind: "measure" }, h.deps);
	// X120 Y150 -> X150 Y120 is 42.4 mm, against 138.9 mm from the park to
	// leg 1's start: the two deadlines cannot be mistaken for each other.
	const at = h.fake.sent.indexOf(TO_Y_RING);
	assert.ok(at >= 0, "no leg-2 arrival on the wire");
	const moveMs = Math.ceil((Math.hypot(30, 30) / 200 + 200 / 3000) * 1000);
	assert.equal(h.fake.deadlines[at], FLOOR_MS + moveMs);
});

test("the progress denominator agrees with the steps a two-leg run takes", async () => {
	const h = harness();
	await runMotion({ kind: "measure" }, h.deps);
	const running = h.states.filter((s) => s.kind === "running");
	const last = running.at(-1);
	assert.ok(last !== undefined && last.kind === "running");
	// Two legs: arrival + shaper + two captures each.
	assert.equal(last.steps, 8);
	assert.equal(last.step, last.steps);
});

test("a tool-change Measure picks the head up ONCE and gives it back ONCE, then returns", async () => {
	const h = harness({ lag: false, tool: 2, machine: { currentTool: 0 } });
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(result.captures.map((c) => c.file), BOTH_AXES);
	const lines = linesOf(h.fake.sent);
	assert.equal(lines.filter((l) => l === "T2").length, 1, "the head is picked up once");
	assert.equal(lines.filter((l) => l === "T0").length, 1, "the head is given back once");
	assert.deepEqual(h.fake.sent.slice(-4), ["T0", "G90", RETURN, "M400"]);
	assert.equal(h.fake.currentTool(), 0);
	assert.deepEqual(h.fake.position(), PARK);
});

test("a failure in leg 2 still returns the head to the position read FIRST", async () => {
	// The second `M593` is leg 2's shaper statement: a short step with no
	// capture, so a refused send there fails the run at once.
	let shapers = 0;
	const h = harness({
		lag: { status: false },
		onSend: (code) => {
			if (code.startsWith("M593") && ++shapers === 2) throw new Error("link dropped");
		},
	});
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "failed", JSON.stringify(result.outcome));
	assert.equal(result.captures.length, 2, "leg 1's captures are kept");
	assert.deepEqual(h.fake.sent.slice(-3), ["G90", RETURN, "M400"]);
	assert.deepEqual(h.fake.position(), PARK);
});

test("a REFUSAL of leg 2 still returns the head: leg 1 left it at the plan, and nothing else would", async () => {
	// The envelope goes away once leg 1's two captures are in, so leg 2's own
	// reading is refused before it is planned.
	const h = harness({ cfg: (downloaded) => (downloaded >= 2 ? { ...ONE_REP, envelope: null } : ONE_REP) });
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.deepEqual(result.outcome, { kind: "refused", refusal: { kind: "no-envelope" } });
	assert.equal(result.captures.length, 2);
	assert.equal(linesOf(h.fake.sent).filter((l) => l === RETURN).length, 1);
	assert.deepEqual(h.fake.sent.slice(-3), ["G90", RETURN, "M400"]);
	assert.deepEqual(h.fake.position(), PARK);
	assert.equal(result.shaper, "left-off", "the restore went out and said what it did");
});

test("a run cancelled BETWEEN its legs still returns the head", async () => {
	const h = harness({ lag: false, cfg: (downloaded) => { if (downloaded >= 2) h.abort.abort(); return ONE_REP; } });
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "cancelled", JSON.stringify(result.outcome));
	assert.deepEqual(h.fake.sent.slice(-3), ["G90", RETURN, "M400"]);
	assert.deepEqual(h.fake.position(), PARK);
});

test("a two-leg Verify puts the operator's shaper back ONCE, after the one return", async () => {
	const spec: ShaperSpec = { type: "mzv", F: hz(40), S: 0.1 };
	const h = harness({ lag: false, machine: { shaping: EI2_PRIOR } });
	const result = await runMotion({ kind: "verify", spec }, { ...h.deps, prefix: "t0_ver" });
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.equal(result.shaper, "put-back");
	const restores = h.fake.sent.filter((c) => c === 'M593 P"ei2" F52 S0.075');
	assert.equal(restores.length, 1, "the prior shaper goes back once, not between the legs");
	assert.deepEqual(h.fake.sent.slice(-4), ["G90", RETURN, "M400", 'M593 P"ei2" F52 S0.075']);
	assert.deepEqual(h.fake.shaping(), EI2_PRIOR);
});
