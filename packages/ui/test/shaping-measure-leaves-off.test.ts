/**
 * #258: a Measure or Sweep run leaves shaping OFF, and the screen's Applied
 * row says so for as long as the board reports it off.
 *
 * Gabe, 2026-12-09, asked whether shaping should stay off after a Measure
 * "because the workflow requires applying contenders and verifying them", and
 * ruled: "Stay off, with a warning: same as above, plus a constant warning on
 * the screen while shaping is off and the workflow is unfinished". The
 * warning half of that is withdrawn (Gabe, 2026-12-10, #286: "and it doesn't
 * need SHAPING IS OFF"); the run still leaves shaping off.
 *
 * Four properties, and each has a check here that is shown able to fail:
 *   1. the wire — a ring and a sweep send ONE M593, the disable, and nothing
 *      after their captures. A verify still puts the prior shaper back, which
 *      is the control that this fixture can see a restore at all;
 *   2. the report — a run says what it left the shaper as, in three words and
 *      not a boolean, so "left off on purpose" is not "failed to put back";
 *   3. the record — a run does NOT touch the tool's results record. The
 *      shaper applied on the machine now is the board's to report;
 *   4. the screen — the RUNNING row reads the board alone: "none" while the
 *      board reports shaping off, whatever the tool's results file says
 *      (Gabe, 2026-12-09: "the file shouldn't be the source, the state of
 *      the machine should be the source"), and not before it has reported.
 *      The status card carries NO shaping-off warning beside it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { planProcedure, type ProcEvent, type SweepPlan, type VerifyPlan } from "../src/shaping/procedure.ts";
import { runMotion } from "../src/shaping/runner.ts";
import { motionBad, type MotionState, stoppedShort } from "../src/shaping/motionRun.ts";
import { runningText, armedRunText, motionStateText } from "../src/shaping/copy.ts";
import { appliedTo, boardShaper } from "../src/shaping/shapingOff.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { SendStop } from "../src/control/machineAbort.ts";
import { hz, mm, mmPerS } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { ShapingConfig } from "../src/config/types.ts";
import {
	EI2_PRIOR, NO_SHAPER, NOW, RATE, TOOLBOARD,
	config, drain, fakeBoard, freshPre, modelWith, priorOf, ringPlan, testClock,
} from "./helpers/shapingMachine.ts";
import { stubShapingBase } from "./helpers/shaping.ts";
import { statusBodySource } from "./helpers/reservedSlot.ts";

const OFF = 'M593 P"none"';
const EI2_LINE = 'M593 P"ei2" F52 S0.075';
const SHAPED = { shaping: EI2_PRIOR } as const;
const SPEC: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };
const SPEC_LINE = 'M593 P"zvd" F40 S0.1';

const sweepPlan = (): SweepPlan => ({
	kind: "sweep",
	start: { x: mm(100), y: mm(100) },
	distMm: mm(60),
	speeds: [mmPerS(100), mmPerS(200)],
	namePrefix: "sweep",
});
const verifyPlan = (): VerifyPlan => ({ kind: "verify", spec: SPEC, ring: ringPlan({ repeats: 1 }) });

/** One plan against a board already running the operator's ei2: every code the
 *  board heard, and every event the run told its watcher. */
async function runOf(plan: Parameters<typeof planProcedure>[0]): Promise<{ sent: string[]; events: ProcEvent[] }> {
	const model = modelWith(SHAPED);
	const r = planProcedure(plan, freshPre(SHAPED), config(), NOW, RATE, priorOf(EI2_PRIOR));
	assert.equal(r.ok, true, "the plan must be accepted — this suite is about what it SENDS");
	if (!r.ok) throw new Error("unreachable");
	const fake = fakeBoard(model);
	const events = await drain(r.proc.run(fake.conn, () => model, testClock()));
	return { sent: fake.sent, events };
}

const m593 = (sent: readonly string[]): string[] => sent.filter(c => c.startsWith("M593"));

/* ---------------------------------------------------------------- 1. the wire */

test("a Measure ring sends ONE M593 — the disable — and no restore after its captures", async () => {
	const { sent } = await runOf(ringPlan({ repeats: 1 }));
	assert.deepEqual(m593(sent), [OFF]);
	const lastCapture = sent.findLastIndex(c => c.startsWith("M956"));
	assert.notEqual(lastCapture, -1, "the fixture must have recorded something");
	assert.deepEqual(m593(sent.slice(lastCapture + 1)), [], "nothing states a shaper after the last capture");
});

test("a Sweep sends ONE M593 — the disable — and no restore after its captures", async () => {
	const { sent } = await runOf(sweepPlan());
	assert.deepEqual(m593(sent), [OFF]);
});

test("positive control: a Verify on the same machine DOES put the operator's shaper back, last", async () => {
	const { sent } = await runOf(verifyPlan());
	assert.deepEqual(m593(sent), [SPEC_LINE, EI2_LINE], "this fixture sees a restore when one is sent");
	assert.equal(sent.at(-1), EI2_LINE);
});

test("a run's last event says what it did about the shaper: left off, or put back", async () => {
	assert.deepEqual((await runOf(ringPlan({ repeats: 1 }))).events.at(-1), { kind: "restored", shaper: "left-off" });
	assert.deepEqual((await runOf(sweepPlan())).events.at(-1), { kind: "restored", shaper: "left-off" });
	assert.deepEqual((await runOf(verifyPlan())).events.at(-1), { kind: "restored", shaper: "put-back" });
});

/* -------------------------------------------------------------- 2. the runner */

const ONE_REP: ShapingConfig = {
	envelope: { x: [50, 250], y: [50, 250] },
	defaults: { distMm: 60, speedMmS: 200, repeats: 1 },
	accelByTool: {},
};

function harness(model = modelWith(SHAPED)) {
	const board = fakeBoard(model);
	const clock = testClock();
	const states: MotionState[] = [];
	return {
		sent: board.sent,
		shaping: board.shaping,
		states,
		deps: {
			conn: board.conn,
			om: () => model,
			cfg: () => ONE_REP,
			tool: 0,
			accel: TOOLBOARD,
			prefix: "t0_ring",
			report: (s: MotionState) => { states.push(s); },
			signal: new AbortController().signal,
			stop: new SendStop(),
			now: clock.now,
			sleep: clock.sleep,
		} satisfies Parameters<typeof runMotion>[1],
	};
}

test("a whole Measure run — two legs — leaves the board with shaping off and says so", async () => {
	const h = harness();
	const result = await runMotion({ kind: "measure" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(m593(h.sent), [OFF, OFF], "one disable per leg, and no ei2 going back after either");
	assert.equal(h.shaping().type, "none", "what the BOARD is left holding");
	assert.equal(result.shaper, "left-off");
	const ended = h.states.at(-1)!;
	assert.equal(ended.kind === "ended" && ended.shaper, "left-off");
});

test("a whole Sweep run leaves the board with shaping off and says so", async () => {
	const h = harness();
	const result = await runMotion({ kind: "sweep" }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.deepEqual(m593(h.sent), [OFF]);
	assert.equal(h.shaping().type, "none");
	assert.equal(result.shaper, "left-off");
});

test("positive control: a whole Verify run puts the operator's shaper back and says THAT", async () => {
	const h = harness();
	const result = await runMotion({ kind: "verify", spec: SPEC }, h.deps);
	assert.equal(result.outcome.kind, "done", JSON.stringify(result.outcome));
	assert.equal(h.shaping().type, "ei2", "the board is back on what it had");
	assert.equal(result.shaper, "put-back");
});

/* ---------------------------------------------------------------- the report */

const ended = (over: Partial<Extract<MotionState, { kind: "ended" }>>): MotionState => ({
	kind: "ended", run: "measure", outcome: { kind: "done" }, captured: 4, expected: 4, touched: true, shaper: "left-off", ...over,
});

test("a Measure that ran says no shaper was put back, calmly — it is not a fault", () => {
	const text = motionStateText(ended({}));
	assert.match(text, /put no shaper back/);
	assert.doesNotMatch(text, /NOT PUT BACK/);
	assert.doesNotMatch(text, /back as it was found/, "the sentence the restore used to earn is no longer true of a Measure");
	assert.equal(motionBad(ended({})), false);
});

test("ABORT, RESET and a dropped run keep THE SHAPER WAS NOT PUT BACK", () => {
	const running: MotionState = { kind: "running", run: "measure", step: 2, steps: 6, label: "X+", captured: 1, expected: 4 };
	for (const by of ["abort", "reset"] as const) {
		const left = stoppedShort(running, by);
		assert.match(motionStateText(left), /THE SHAPER WAS NOT PUT BACK/, by);
		assert.equal(motionBad(left), true, by);
	}
	assert.match(motionStateText(ended({ shaper: "not-put-back" })), /THE SHAPER WAS NOT PUT BACK/);
});

test("positive control: a Verify that put the shaper back still says so", () => {
	assert.match(motionStateText(ended({ run: "verify", shaper: "put-back" })), /back as it was found/);
});

test("the state between the last capture and the end no longer claims a shaper is being put back", () => {
	const text = motionStateText({ kind: "restoring", run: "measure", captured: 4, expected: 4 });
	assert.doesNotMatch(text, /shaper back/);
	assert.match(text, /4 of 4 captures/);
});

test("the Measure and Sweep confirms say shaping is left off, where a Verify's says it is put back", () => {
	for (const kind of ["measure", "sweep"] as const) {
		assert.match(armedRunText({ kind }, 4, 60, 200, "a.csv", "b.csv"), /Shaping is left off afterwards/, kind);
	}
	const verify = armedRunText({ kind: "verify", spec: SPEC }, 4, 60, 200, "a.csv", "b.csv");
	assert.doesNotMatch(verify, /left off/);
	assert.match(verify, /put back afterwards/);
});

/* ---------------------------------------------------------------- 4. the screen */

test("the RUNNING row reads the board alone: off -> none, a shaper -> that shaper", () => {
	assert.equal(runningText(appliedTo(0, 0, NO_SHAPER), 0), "none");
	assert.equal(runningText(appliedTo(0, 0, EI2_PRIOR), 0), "EI2 · F52.0 · S0.075", "the board reporting a shaper is what the row shows, whoever set it");
	assert.equal(appliedTo.length, 3, "the tool, the machine's tool and the board: there is no input for a results record to arrive in");
});

test("three readings of the board: not reported is neither off nor running", () => {
	assert.equal(boardShaper({ type: "" }), "unreported");
	assert.equal(boardShaper({ type: "none" }), "off");
	assert.equal(boardShaper({ type: "ei2" }), "running");
	// #286: the RUNNING row reads the same three, through the same reading.
	const on = (type: string): string => appliedTo(0, 0, { type, frequency: 52, damping: 0.075, amplitudes: [], delays: [] }).kind;
	assert.equal(on(""), "unreported");
	assert.equal(on("none"), "none");
	assert.equal(on("ei2"), "shaper");
});

/* ---------------------------------------------------------------- 3. the record */

/** A service whose connector answers at once and remembers what it was sent. */
function liveService() {
	const base = stubShapingBase();
	const calls: string[] = [];
	const connector = {
		sendCode: async (code: string) => { calls.push(String(code)); return ""; },
		upload: async (path: string) => { calls.push(`upload ${path}`); },
		download: async (path: string) => { calls.push(`download ${path}`); throw new FileNotFoundError(path); },
		mkdir: async () => undefined,
	} as unknown as Connector;
	const om = { om: { boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return { calls, base: { ...base, connector, om } };
}

test("the board reports none and the tool's record says a shaper is applied -> the RUNNING row says none", async () => {
	await createRoot(async dispose => {
		const { base } = liveService();
		const svc = shapingService(base);
		await svc.applyShaper(0, SPEC, "send");
		assert.deepEqual(svc.store.applied(0), { kind: "known", applied: SPEC }, "the fixture: the record says a shaper is applied");
		// The operator sends M593 P"none" from the console. The record does not
		// know, and is not asked.
		assert.equal(runningText(appliedTo(0, 0, NO_SHAPER), 0), "none");
		assert.notEqual(runningText(appliedTo(0, 0, EI2_PRIOR), 0), "none", "the control: the same record, a shaped board");
		dispose();
	});
});

test("a run does not touch the applied record, and has no route to: the slot has no such member", async () => {
	await createRoot(async dispose => {
		const { base, calls } = liveService();
		const svc = shapingService(base);
		await svc.applyShaper(0, SPEC, "send");
		calls.length = 0;
		const slot = svc.beginMotion()!;
		assert.equal("shaperStated" in slot, false);
		slot.report(ended({}));
		assert.deepEqual(svc.resultsFor(0).applied, SPEC, "the record is the results file's, and a Measure does not write it");
		assert.deepEqual(calls, [], "and a run that ended wrote nothing to the card");
		dispose();
	});
});

/* ------------------------------------------------- the warning that is gone */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");

/** The RUNNING row of a status body: from its `<p>` to the first `</p>`. */
function runningRow(body: string): string {
	const row = /<p class="shp-active shp-reading">\s*<span class="shp-cap shp-reading-cap">RUNNING<\/span>(?:(?!<\/p>)[\s\S])*<\/p>/.exec(body);
	assert.notEqual(row, null, "the RUNNING row must still open the status card");
	return row![0];
}

/** Why a status body still carries the shaping-off warning, or "" when it does not. */
function whyWarns(body: string): string {
	if (/class="shp-said"/.test(runningRow(body))) return "the RUNNING row holds a reserved slot";
	if (/shapingOffText|shapingIsOff/.test(body)) return "the card calls the warning's predicate or its words";
	if (/SHAPING IS OFF/i.test(body)) return "the card spells the warning out";
	return "";
}

test("the status card has no shaping-off warning: the RUNNING row is the caption and the reading", () => {
	// Gabe, 2026-12-10: "and it doesn't need SHAPING IS OFF."
	const body = statusBodySource(cards);
	assert.equal(whyWarns(body), "");
	assert.doesNotMatch(cards, /shapingOffText|shapingIsOff/, "nor does any other card in the file");
	assert.match(runningRow(body), /<span class="shp-running"/, "the reading is still in the row");
});

test("red check: the same predicate sees the warning the card used to carry", () => {
	const wrap = (row: string, decl = ""): string => `export function ShapingStatusBody() {\n${decl}\treturn (\n\t\t<>\n${row}\n\t\t</>\n\t);\n}\n`;
	const plain = '<p class="shp-active shp-reading"><span class="shp-cap shp-reading-cap">RUNNING</span><span class="shp-running">x</span></p>';
	const slotted = '<p class="shp-active shp-reading"><span class="shp-cap shp-reading-cap">RUNNING</span><span class="shp-said" role="status" title={off()}>{off()}</span></p>';
	assert.equal(whyWarns(wrap(plain)), "", "the control: a row with no warning passes");
	assert.match(whyWarns(wrap(slotted)), /reserved slot/);
	assert.match(whyWarns(wrap(plain, "\tconst off = (): string => shapingOffText(shapingIsOff(shaping()));\n")), /predicate or its words/);
	assert.match(whyWarns(wrap(`${plain}<p>Shaping is off</p>`)), /spells the warning out/);
});

test("the ABORT sentence keeps its slot: the status card has exactly one reserved slot, and it is not the RUNNING row's", () => {
	const body = statusBodySource(cards);
	assert.deepEqual(body.match(/<span class="shp-said"[^>]*>\{(\w+)\(\)\}<\/span>/g), ['<span class="shp-said" role="status" title={said()}>{said()}</span>']);
});

test("the RUNNING row reads the board through the one reading, and the card never compares the board's type itself", () => {
	const body = statusBodySource(cards);
	assert.match(body, /appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\)/);
	assert.doesNotMatch(body, /shaping\(\)\.type\s*[!=]==/, "and nothing in the card compares the board's type for itself");
});
