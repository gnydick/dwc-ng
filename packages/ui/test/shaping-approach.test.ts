/**
 * #256 — a run whose head is parked outside the shaping envelope is not
 * refused: it moves to the plan's start by itself and measures.
 *
 * Owner ruling (Gabe, 2026-12-09): "yes, move directly to it. the design of
 * loading tool scripts should always be that they end up at a safe position
 * for anything, which is how they are designed". So the reading no longer asks
 * where the head is parked, the first motion is one straight XY move to the
 * plan's start, and that move's path is not checked against the envelope.
 * Every point the PLAN visits still is.
 *
 * The position these tests park at is the one seen on the machine on
 * 2026-12-09, after loading T0: X-26.9 Y206.7, with the fixture box at 50..250.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { Preconditions, runPriorOf, type Refusal } from "../src/shaping/preconditions.ts";
import { planProcedure, type Plan, type SweepPlan } from "../src/shaping/procedure.ts";
import { runMotion } from "../src/shaping/runner.ts";
import { SendStop } from "../src/control/machineAbort.ts";
import type { ShapingConfig } from "../src/config/types.ts";
import { hz, mm, mmPerS } from "../src/shaping/engine/units.ts";
import {
	EI2_PRIOR, NOW, RATE, TOOLBOARD, axis, config, drain, errorOf, fakeBoard, freshPre, kinds, modelWith, ringPlan, testClock,
	type FakeOptions, type ModelOverrides,
} from "./helpers/shapingMachine.ts";

/** Outside the fixture box (50..250) on X, as the machine was found. */
const OUTSIDE = { x: -26.9, y: 206.7 } as const;
/** Inside the box, and not on the plan's start. */
const INSIDE = { x: 120, y: 140 } as const;
/** The fixture ring's start, and the feed of its 200 mm/s. */
const TO_START = "G1 X100 Y100 F12000";

const parkedAt = (at: { readonly x: number; readonly y: number }, over: ModelOverrides = {}): ModelOverrides =>
	({ axes: [axis("X", true, at.x), axis("Y", true, at.y), axis("Z", true, 5)], ...over });

/** Every line the board heard, one code each: a request may carry several. */
const linesOf = (wire: readonly string[]): string[] => wire.flatMap((request) => request.split("\n"));

const positionOf = (model: ReturnType<typeof modelWith>): { x: number | null; y: number | null } => ({
	x: model.move.axes.find((a) => a.letter === "X")?.userPosition ?? null,
	y: model.move.axes.find((a) => a.letter === "Y")?.userPosition ?? null,
});

/** Plan `plan` for `tool` on a machine parked at `at` and run it on the fake. */
async function runFrom(
	at: { readonly x: number; readonly y: number },
	tool: number,
	plan: Plan = ringPlan({ repeats: 1 }),
	opts: FakeOptions = {},
) {
	const machine = parkedAt(at);
	const model = modelWith(machine);
	const pre = freshPre(machine);
	const planned = planProcedure(plan, pre, config(), NOW, RATE, runPriorOf(pre, tool));
	if (!planned.ok) throw new Error(`fixture refused: ${JSON.stringify(planned.refusal)}`);
	const fake = fakeBoard(model, opts);
	const events = await drain(planned.proc.run(fake.conn, () => model, testClock()));
	return { wire: fake.sent, deadlines: fake.deadlines, lines: linesOf(fake.sent), events, model, steps: planned.proc.steps };
}

/** A two-speed sweep from the fixture start: slowest pass first, as a real one. */
const SWEEP: SweepPlan = { kind: "sweep", start: { x: mm(100), y: mm(100) }, distMm: mm(60), speeds: [mmPerS(25), mmPerS(200)], namePrefix: "sweep" };
/** 170 mm from the sweep's start, along X. */
const FAR = { x: 270, y: 100 } as const;
/** The sweep's approach: its start, at its TOP speed (200 mm/s). */
const SWEEP_APPROACH = "G1 X100 Y100 F12000";
/** The first pass's own positioning move: the same point at that pass's 25 mm/s. */
const SWEEP_POSITION = "G1 X100 Y100 F1500";
/** The flat per-request budget the approach deadline sits on (SEND_FLOOR_MS). */
const FLOOR_MS = 5000;

// The arm is gone from the union, so naming it is a compile error. The
// directive below is what `tsc -b` checks: with the arm present it is unused.
// @ts-expect-error #256: `head-outside-envelope` is not a refusal any more
const GONE: Refusal = { kind: "head-outside-envelope", point: { x: 0, y: 0 } };
void GONE;

test("a head parked outside the box is a reading a run may be planned from — no refusal", () => {
	const r = Preconditions.read(modelWith(parkedAt(OUTSIDE)), config(), TOOLBOARD, NOW);
	assert.equal(r.ok, true, JSON.stringify(r));
	if (!r.ok) return;
	// The position it carries is where the head IS, outside the box and all.
	assert.deepEqual({ x: Number(r.pre.position.x), y: Number(r.pre.position.y) }, OUTSIDE);
});

test("parked outside: the first motion code is the direct move to the plan's start, and the run records", async () => {
	const { lines, events } = await runFrom(OUTSIDE, 0);
	assert.ok(kinds(events).includes("done"), `the run did not finish: ${errorOf(events)}`);
	const moves = lines.filter((l) => /^G[0-3] /.test(l));
	assert.equal(moves[0], TO_START);
	// Absolute first: a G1 sent in G91 would be a delta from a point outside.
	assert.ok(lines.indexOf("G90") >= 0 && lines.indexOf("G90") < lines.indexOf(TO_START), "the approach went out before G90");
	assert.equal(lines.filter((l) => l.startsWith("M956")).length, 2, "both captures were armed");
});

test("the approach is ONE straight move: nothing else travels before the first capture is armed", async () => {
	const { lines } = await runFrom(OUTSIDE, 0);
	const firstArm = lines.findIndex((l) => l.startsWith("M956"));
	assert.ok(firstArm > 0, "the run armed nothing");
	// No dog-leg and no detour through the box: the approach, then the first
	// pass's own positioning move to the same point — which goes nowhere.
	assert.deepEqual(lines.slice(0, firstArm).filter((l) => /^G[0-3] /.test(l)), [TO_START, TO_START]);
});

test("parked inside: the approach is its own step, first, and the passes are what they were", async () => {
	const { wire, steps } = await runFrom(INSIDE, 0);
	assert.deepEqual(steps.map((s) => s.label), ["move to start", "shaper none", "X+ 200 mm/s (1/1)", "X- 200 mm/s (1/1)"]);
	assert.deepEqual(wire.slice(0, 18), [
		"G90", TO_START, "M400",
		'M593 P"none"',
		"G90", TO_START, "M400", "G4 P500", 'M956 P20.0 S1508 A2 F"ring_Xp0.csv"\nG1 X160 Y100 F12000', "M400", "G4 P731",
		"G90", "G1 X160 Y100 F12000", "M400", "G4 P500", 'M956 P20.0 S1508 A2 F"ring_Xm0.csv"\nG1 X100 Y100 F12000', "M400", "G4 P731",
	]);
});

test("a sweep's approach runs at the plan's top speed, before the slow first pass positions", async () => {
	const { lines, events } = await runFrom(FAR, 0, SWEEP);
	assert.ok(kinds(events).includes("done"), `the run did not finish: ${errorOf(events)}`);
	const moves = lines.filter((l) => /^G[0-3] /.test(l));
	// 170 mm at 200 mm/s, not at the first pass's 25 mm/s.
	assert.equal(moves[0], SWEEP_APPROACH);
	assert.equal(moves[1], SWEEP_POSITION);
});

test("the approach's deadline is the 170 mm move it sends: floor + the move's own time", async () => {
	const { wire, deadlines } = await runFrom(FAR, 0, SWEEP);
	// 170 mm at 200 mm/s under the fixture's 3000 mm/s²: 170/200 + 200/3000 s.
	const moveMs = Math.ceil((170 / 200 + 200 / 3000) * 1000);
	assert.equal(moveMs, 917);
	assert.deepEqual(wire.slice(0, 3), ["G90", SWEEP_APPROACH, "M400"]);
	assert.deepEqual(deadlines.slice(0, 3), [FLOOR_MS + moveMs, FLOOR_MS + moveMs, FLOOR_MS + moveMs]);
});

test("the approach's deadline follows the distance: a nearer park is a shorter deadline, the same wire", async () => {
	// The A/B half for the deadline: one producer for the move and its budget,
	// so the distance moves the budget and nothing on the wire.
	const far = await runFrom(FAR, 0, SWEEP);
	const near = await runFrom({ x: 110, y: 100 }, 0, SWEEP);
	const there = await runFrom({ x: 100, y: 100 }, 0, SWEEP);
	// Up to the restore, whose return names the park.
	assert.deepEqual(near.wire.slice(0, -3), far.wire.slice(0, -3));
	assert.ok(far.deadlines[1]! > near.deadlines[1]!, `${far.deadlines[1]} vs ${near.deadlines[1]}`);
	// Already at the start: a move of no length is the floor alone.
	assert.equal(there.deadlines[1], FLOOR_MS);
});

test("the first pass's deadline does not depend on where the head was parked", async () => {
	const far = await runFrom(FAR, 0, SWEEP);
	const there = await runFrom({ x: 100, y: 100 }, 0, SWEEP);
	const at = far.wire.indexOf(SWEEP_POSITION);
	assert.ok(at > 0, "the first pass never positioned");
	assert.equal(far.deadlines[at], there.deadlines[there.wire.indexOf(SWEEP_POSITION)]);
});

test("where the head is parked changes only the return: outside and inside are one wire up to it", async () => {
	// The A/B half. A run with no tool change names its found position in one
	// code only — the return's G1 — so there is no second path for a head
	// outside the box.
	const outside = await runFrom(OUTSIDE, 0);
	const inside = await runFrom(INSIDE, 0);
	assert.deepEqual(outside.wire.slice(0, -2), inside.wire.slice(0, -2));
	assert.deepEqual([outside.wire.at(-2), inside.wire.at(-2)], ["G1 X-26.9 Y206.7 F12000", "G1 X120 Y140 F12000"]);
	assert.equal(outside.wire.at(-1), inside.wire.at(-1));
	assert.deepEqual(outside.steps, inside.steps);
});

test("parked outside: a plan that leaves the envelope still refuses, naming the planned point", () => {
	const pre = freshPre(parkedAt(OUTSIDE));
	const r = planProcedure(ringPlan({ start: { x: mm(220), y: mm(100) } }), pre, config(), NOW, RATE, runPriorOf(pre, 0));
	assert.equal(r.ok, false);
	if (r.ok) return;
	// The far end of the ring, not the head: X-26.9 is nowhere in the refusal.
	assert.deepEqual(r.refusal, { kind: "plan-leaves-envelope", point: { x: 280, y: 100 } });
});

test("parked outside: a sweep whose corner leaves the box still refuses", () => {
	const pre = freshPre(parkedAt(OUTSIDE));
	const sweep: SweepPlan = { kind: "sweep", start: { x: mm(100), y: mm(220) }, distMm: mm(60), speeds: [mmPerS(50)], namePrefix: "sweep" };
	const r = planProcedure(sweep, pre, config(), NOW, RATE, runPriorOf(pre, 0));
	assert.equal(r.ok, false);
	if (r.ok) return;
	assert.deepEqual(r.refusal, { kind: "plan-leaves-envelope", point: { x: 100, y: 280 } });
});

for (const found of [{ name: "inside", at: INSIDE, back: "G1 X120 Y140 F12000" }, { name: "outside", at: OUTSIDE, back: "G1 X-26.9 Y206.7 F12000" }]) {
	test(`parked ${found.name}: a run that changed tools ends with the head back where it was found`, async () => {
		// Tool 2 on a machine holding tool 0: the one run whose restore moves,
		// because giving the tool back leaves the head at the dock.
		const { lines, events, model } = await runFrom(found.at, 2);
		assert.deepEqual(kinds(events).slice(-2), ["done", "restored"], errorOf(events));
		const moves = lines.filter((l) => /^G[0-3] /.test(l));
		assert.equal(moves[moves.length - 1], found.back);
		assert.ok(lines.lastIndexOf(found.back) > lines.lastIndexOf("T0"), "the return went out before the tool was given back");
		assert.deepEqual(positionOf(model), found.at);
	});
}

// The return is not a tool change's alone (Gabe, 2026-12-10: "yes, return to
// the found position too"): a run that changed nothing still ends where it began.
for (const found of [{ name: "inside", at: INSIDE, back: "G1 X120 Y140 F12000" }, { name: "outside", at: OUTSIDE, back: "G1 X-26.9 Y206.7 F12000" }]) {
	test(`parked ${found.name}: a run with NO tool change ends with the head back where it was found`, async () => {
		const { wire, lines, events, model } = await runFrom(found.at, 0);
		assert.deepEqual(kinds(events).slice(-2), ["done", "restored"], errorOf(events));
		// The last thing on the wire, and nothing else in the restore: a ring
		// leaves shaping off and there is no tool to give back.
		assert.deepEqual(wire.slice(-3), ["G90", found.back, "M400"]);
		assert.equal(lines.includes("T0"), false, "a run with no tool change sent a T");
		assert.deepEqual(positionOf(model), found.at);
	});
}

test("the return is one path: a tool-change run's is the same three codes behind its T", async () => {
	const plain = await runFrom(INSIDE, 0);
	const changed = await runFrom(INSIDE, 2);
	assert.deepEqual(changed.wire.slice(-4), ["T0", ...plain.wire.slice(-3)]);
});

test("a sweep returns at its top speed, under a deadline for the farthest the plan can be from the park", async () => {
	const { wire, deadlines, events, model } = await runFrom(FAR, 0, SWEEP);
	assert.deepEqual(kinds(events).slice(-2), ["done", "restored"], errorOf(events));
	assert.deepEqual(wire.slice(-3), ["G90", "G1 X270 Y100 F12000", "M400"]);
	assert.deepEqual(positionOf(model), FAR);
	// The farthest planned point from X270 Y100 is the Y corner, X100 Y160.
	const moveMs = Math.ceil((Math.hypot(170, 60) / 200 + 200 / 3000) * 1000);
	assert.deepEqual(deadlines.slice(-3), [FLOOR_MS + moveMs, FLOOR_MS + moveMs, FLOOR_MS + moveMs]);
});

test("a verify with no tool change returns first, then puts the prior shaper back", async () => {
	const machine = parkedAt(INSIDE, { shaping: EI2_PRIOR });
	const model = modelWith(machine);
	const pre = freshPre(machine);
	const verify: Plan = { kind: "verify", spec: { type: "zvd", F: hz(40), S: 0.1 }, ring: ringPlan({ repeats: 1 }) };
	const planned = planProcedure(verify, pre, config(), NOW, RATE, runPriorOf(pre, 0));
	if (!planned.ok) throw new Error(`fixture refused: ${JSON.stringify(planned.refusal)}`);
	const fake = fakeBoard(model);
	await drain(planned.proc.run(fake.conn, () => model, testClock()));
	// The order a tool-change restore already had: the move, then the shaper.
	assert.deepEqual(fake.sent.slice(-4), ["G90", "G1 X120 Y140 F12000", "M400", 'M593 P"ei2" F52 S0.075']);
});

test("a run that FAILS part-way with no tool change still returns the head", async () => {
	// A carriage that drifts on every move fails the position check before the
	// second pass; the restore goes out all the same.
	const { wire, events } = await runFrom(INSIDE, 0, ringPlan({ repeats: 1 }), { driftOnMove: 1 });
	assert.ok(kinds(events).includes("failed"), "fixture: the run was meant to fail");
	assert.equal(kinds(events).includes("done"), false);
	assert.deepEqual(wire.slice(-3), ["G90", "G1 X120 Y140 F12000", "M400"]);
	assert.equal(kinds(events).at(-1), "restored");
});

test("parked outside: a tool-change run still approaches the plan's start after the change", async () => {
	const { lines, events } = await runFrom(OUTSIDE, 2);
	assert.ok(kinds(events).includes("done"), `the run did not finish: ${errorOf(events)}`);
	const select = lines.indexOf("T2");
	assert.ok(select >= 0, "no T2 on the wire");
	assert.equal(lines.slice(select).find((l) => /^G[0-3] /.test(l)), TO_START);
});

/** One-repeat rings on both axes, in the fixture box: X from 120,150 and Y from 150,120. */
const ONE_REP: ShapingConfig = {
	envelope: { x: [50, 250], y: [50, 250] },
	defaults: { distMm: 60, speedMmS: 200, repeats: 1 },
	accelByTool: {},
};

test("a whole Measure run from outside the box is offered, approaches, and records both axes", async () => {
	const model = modelWith(parkedAt(OUTSIDE));
	const fake = fakeBoard(model);
	const clock = testClock();
	const result = await runMotion({ kind: "measure" }, {
		conn: fake.conn,
		om: () => model,
		cfg: () => ONE_REP,
		tool: 0,
		accel: TOOLBOARD,
		prefix: "t0_ring",
		report: () => {},
		signal: new AbortController().signal,
		stop: new SendStop(),
		now: clock.now,
		sleep: clock.sleep,
	});
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(result.captures.map((c) => c.file), ["t0_ring_Xp0.csv", "t0_ring_Xm0.csv", "t0_ring_Yp0.csv", "t0_ring_Ym0.csv"]);
	const moves = linesOf(fake.sent).filter((l) => /^G[0-3] /.test(l));
	assert.equal(moves[0], "G1 X120 Y150 F12000", "the first motion is the move to the X ring's start");
});
