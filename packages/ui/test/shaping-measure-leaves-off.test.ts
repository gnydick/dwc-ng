/**
 * #258: a Measure or Sweep run leaves shaping OFF, and the screen says so for
 * as long as it stays off with nothing applied.
 *
 * Gabe, 2026-12-09, asked whether shaping should stay off after a Measure
 * "because the workflow requires applying contenders and verifying them", and
 * ruled: "Stay off, with a warning: same as above, plus a constant warning on
 * the screen while shaping is off and the workflow is unfinished".
 *
 * Four properties, and each has a check here that is shown able to fail:
 *   1. the wire — a ring and a sweep send ONE M593, the disable, and nothing
 *      after their captures. A verify still puts the prior shaper back, which
 *      is the control that this fixture can see a restore at all;
 *   2. the report — a run says what it left the shaper as, in three words and
 *      not a boolean, so "left off on purpose" is not "failed to put back";
 *   3. the record — a run that states `M593 P"none"` clears the tool's applied
 *      shaper, because that is what is now on the machine;
 *   4. the warning — one predicate: the board reports no shaper AND the tool's
 *      record holds no applied one. Apply clears it; so does the board.
 *
 * The slot the warning sits in is test/shaping-status-said-slot.test.ts's
 * construction, checked here for this slot by the same shared predicate.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { planProcedure, type ProcEvent, type SweepPlan, type VerifyPlan } from "../src/shaping/procedure.ts";
import { runMotion } from "../src/shaping/runner.ts";
import { motionBad, type MotionState, stoppedShort } from "../src/shaping/motionRun.ts";
import { armedRunText, motionStateText, shapingOffText } from "../src/shaping/copy.ts";
import { shaperLive, shapingOffUnfinished } from "../src/shaping/shapingOff.ts";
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
import { statusBodySource, whyConditional } from "./helpers/reservedSlot.ts";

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

test("the step that states a shaper says which, before it is sent — null is the disable", async () => {
	const stated = (events: readonly ProcEvent[]): unknown[] =>
		events.flatMap(e => (e.kind === "step" && e.shaper !== undefined ? [e.shaper.through] : []));
	assert.deepEqual(stated((await runOf(ringPlan({ repeats: 1 }))).events), [null]);
	assert.deepEqual(stated((await runOf(sweepPlan())).events), [null]);
	assert.deepEqual(stated((await runOf(verifyPlan())).events), [SPEC]);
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
	const stated: Array<ShaperSpec | null> = [];
	const states: MotionState[] = [];
	return {
		sent: board.sent,
		shaping: board.shaping,
		stated,
		states,
		deps: {
			conn: board.conn,
			om: () => model,
			cfg: () => ONE_REP,
			tool: 0,
			accel: TOOLBOARD,
			prefix: "t0_ring",
			report: (s: MotionState) => { states.push(s); },
			shaperStated: (through: ShaperSpec | null) => { stated.push(through); },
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
	assert.deepEqual(h.stated, [null, null], "the screen is told shaping was switched off, once per leg");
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
	assert.equal(h.stated.includes(null), false, "a verify never tells the screen shaping was switched off");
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

/* --------------------------------------------------------------- 4. the warning */

test("the warning is one predicate: the board reports no shaper AND the tool has none applied", () => {
	const none = { kind: "known", applied: null } as const;
	const applied = { kind: "known", applied: SPEC } as const;
	assert.equal(shapingOffUnfinished(NO_SHAPER, none), true);
	assert.equal(shapingOffUnfinished(NO_SHAPER, applied), false, "Apply clears it, even one that only wrote the tool's macro");
	assert.equal(shapingOffUnfinished(EI2_PRIOR, none), false, "the board reporting a shaper clears it, whoever set it");
	assert.equal(shapingOffUnfinished(EI2_PRIOR, applied), false);
});

test("an empty type is no shaper, exactly as the Running row already reads it", () => {
	assert.equal(shaperLive({ type: "" }), false);
	assert.equal(shaperLive({ type: "none" }), false);
	assert.equal(shaperLive({ type: "ei2" }), true);
	assert.equal(shapingOffUnfinished({ ...NO_SHAPER, type: "" }, { kind: "known", applied: null }), true);
});

test("the warning has words when it is on and none when it is off", () => {
	assert.match(shapingOffText(true), /SHAPING IS OFF/);
	assert.match(shapingOffText(true), /[Aa]pply/);
	assert.equal(shapingOffText(false), "");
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

test("Measure states the disable -> the tool's applied shaper is cleared -> warning; Apply -> warning gone", async () => {
	await createRoot(async dispose => {
		const { base } = liveService();
		const svc = shapingService(base);
		// A tool that had a shaper applied last week.
		await svc.applyShaper(0, SPEC, "send");
		assert.deepEqual(svc.resultsFor(0).applied, SPEC);
		assert.equal(shapingOffUnfinished(NO_SHAPER, svc.store.applied(0)), false, "the control: applied, so no warning");

		// Today's Measure switches shaping off.
		const slot = svc.beginMotion()!;
		slot.shaperStated(0, null);
		assert.equal(svc.resultsFor(0).applied, null, "what is on the machine for T0 is now nothing");
		assert.equal(shapingOffUnfinished(NO_SHAPER, svc.store.applied(0)), true);

		// The board flips shaping on outside the UI: gone, with the record untouched.
		assert.equal(shapingOffUnfinished(EI2_PRIOR, svc.store.applied(0)), false);

		// Apply sets a shaper: gone, whatever the board has got round to reporting.
		slot.report(ended({}));
		await svc.applyShaper(0, SPEC, "send");
		assert.equal(shapingOffUnfinished(NO_SHAPER, svc.store.applied(0)), false);
		dispose();
	});
});

test("a Verify stating its candidate does not clear the applied shaper", async () => {
	await createRoot(async dispose => {
		const { base } = liveService();
		const svc = shapingService(base);
		await svc.applyShaper(0, SPEC, "send");
		svc.beginMotion()!.shaperStated(0, { type: "ei2", F: hz(52), S: 0.075 });
		assert.deepEqual(svc.resultsFor(0).applied, SPEC);
		dispose();
	});
});

test("the record survives ABORT and RESET: a stopped Measure still switched shaping off", async () => {
	await createRoot(async dispose => {
		const { base } = liveService();
		const svc = shapingService(base);
		await svc.applyShaper(0, SPEC, "send");
		const slot = svc.beginMotion()!;
		slot.report({ kind: "running", run: "measure", step: 1, steps: 6, label: "shaper none", captured: 0, expected: 4 });
		svc.reset();
		// The run was already sending when RESET dropped it.
		slot.shaperStated(0, null);
		assert.equal(svc.resultsFor(0).applied, null, "a board fact is recorded whatever the screen was reset to");
		assert.equal(shapingOffUnfinished(NO_SHAPER, svc.store.applied(0)), true);
		dispose();
	});
});

test("a tool with nothing applied is not marked unsaved by a Measure", async () => {
	await createRoot(async dispose => {
		const { base } = liveService();
		const svc = shapingService(base);
		// The card is read first: "nothing applied" is only known once it is.
		await svc.store.load(0);
		svc.beginMotion()!.shaperStated(0, null);
		assert.equal(svc.store.unsaved(0), false, "nothing changed, so there is nothing to write down");
		dispose();
	});
});

/* ------------------------------------------------------------------ the slot */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
const OFF_SLOT = /<span class="shp-said" role="status" title=\{off\(\)\}>\{off\(\)\}<\/span>/;

test("the warning's slot is rendered in every state — nothing can take it out of the tree", () => {
	assert.equal(whyConditional(statusBodySource(cards), OFF_SLOT), "");
});

test("red check: the same predicate refuses the warning behind Show, behind &&, and a missing slot", () => {
	const slot = '<span class="shp-said" role="status" title={off()}>{off()}</span>';
	const wrap = (inner: string): string => `export function ShapingStatusBody() {\n\treturn (\n\t\t<>\n${inner}\n\t\t</>\n\t);\n}\n`;
	assert.equal(whyConditional(wrap(`<p>${slot}</p>`), OFF_SLOT), "", "the control: a plain slot passes");
	assert.match(whyConditional(wrap(`<Show when={off() !== ""}>${slot}</Show>`), OFF_SLOT), /inside <Show>/);
	assert.match(whyConditional(wrap(`<p>{off() !== "" && ${slot}}</p>`), OFF_SLOT), /inside a \{…\} expression/);
	assert.match(whyConditional(wrap("<p />"), OFF_SLOT), /not in the returned JSX/);
});

test("the warning is the last item of the Running row, and its words come from the one predicate", () => {
	const body = statusBodySource(cards);
	assert.match(
		body,
		/<p class="shp-active">\s*<span class="shp-cap">Running<\/span>(?:(?!<\/p>)[\s\S])*<span class="shp-said" role="status" title=\{off\(\)\}>\{off\(\)\}<\/span>\s*<\/p>/,
		"the slot must close the Running row — the row that says what the board is running",
	);
	assert.match(body, /const off = \(\): string => shapingOffText\(shapingOffUnfinished\(shaping\(\), svc\.applied\(\)\)\);/);
	assert.match(body, /when=\{shaperLive\(shaping\(\)\)\}/, "the row and the warning read the board through the same function");
});
