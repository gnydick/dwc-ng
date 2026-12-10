/**
 * ABORT and RESET on the Shaping screen (#254).
 *
 * Gabe, 2026-12-09: "cancel should cancel, period", and "there should be a
 * RESET button for the screen to reset the state, and an ABORT button to stop
 * all machine motion. they would naturally sit together as global for the
 * screen". The forms are his too: `M25.1 S1` on RRF 3.7.1
 * (reference/3.7/duet-gcode.md, M25.1) and the `abort` meta-command on 3.6.3
 * (reference/duet-gcode.md, "Conditional execution, loops, and other command
 * words").
 *
 * Four things are held here, each through the real code rather than a copy:
 *
 *  1. the builder's two forms;
 *  2. `abortMachine` stops this tab's run BEFORE the code goes out, and sends
 *     exactly one code — or none, when the board's firmware line is unknown;
 *  3. a stopped run sends nothing more, the restore included, while a
 *     cancelled one still restores (the positive control);
 *  4. the real service: ABORT ends the run it finds, RESET sends nothing and
 *     frees the screen, and neither button can be greyed out.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import type { Connector } from "@dwc-ng/connector";
import { cmd } from "../src/control/commands.ts";
import { abandonRun, abortMachine, type AbortState, SendStop } from "../src/control/machineAbort.ts";
import { createArmed } from "../src/control/armed.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { abortStateText, motionStateText, statusMessageText } from "../src/shaping/copy.ts";
import { motionBad, motionBusy, type MotionState } from "../src/shaping/motionRun.ts";
import { planProcedure, type VerifyPlan } from "../src/shaping/procedure.ts";
import { runMotion } from "../src/shaping/runner.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { ShapingConfig } from "../src/config/types.ts";
import { stubShapingBase } from "./helpers/shaping.ts";
import { config, drain, EI2_PRIOR, fakeBoard, freshPre, kinds, modelWith, NOW, priorOf, RATE, ringPlan, testClock, TOOLBOARD } from "./helpers/shapingMachine.ts";

const src = (rel: string): string => readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");

/* ------------------------------------------------------------- 1. the forms */

test("ABORT is `M25.1 S1` on the 3.7 line and the `abort` meta-command on the 3.6 line", () => {
	assert.equal(cmd.abortMotion("3.7"), "M25.1 S1");
	assert.equal(cmd.abortMotion("3.6"), "abort");
});

test("the abort builder has no form for anything that is not a pinned line", () => {
	// The parameter type already refuses this; the throw is what a cast gets.
	assert.throws(() => cmd.abortMotion("3.8" as never), /unhandled firmware line/);
});

/* ------------------------------------------------------- 2. abortMachine */

type Recorder = { readonly sent: string[]; readonly connector: Pick<Connector, "sendCode"> };

function recorder(onSend?: (code: string) => string | Promise<string>): Recorder {
	const sent: string[] = [];
	return {
		sent,
		connector: {
			sendCode: async (code) => {
				sent.push(String(code));
				return (await onSend?.(String(code))) ?? "";
			},
		},
	};
}

const boards = (firmwareVersion: string | null): { boards: Array<{ firmwareVersion?: string }> } =>
	({ boards: firmwareVersion === null ? [] : [{ firmwareVersion }] });

for (const [version, code] of [["3.7.1", "M25.1 S1"], ["3.6.3", "abort"]] as const) {
	test(`RRF ${version}: abortMachine sends exactly ${code}, once`, async () => {
		const rec = recorder();
		const states: AbortState[] = [];
		const result = await abortMachine({ connector: rec.connector, om: boards(version) as never }, [], s => states.push(s));
		assert.deepEqual(rec.sent, [code]);
		assert.deepEqual(result, { kind: "sent", code, reply: "" });
		assert.deepEqual(states.map(s => s.kind), ["sending", "sent"]);
	});
}

test("the run is stopped BEFORE the code goes out, not after the board answers", async () => {
	const stop = new SendStop();
	let stoppedAtSend: boolean | null = null;
	const rec = recorder(() => { stoppedAtSend = stop.stopped; return ""; });
	assert.equal(stop.stopped, false, "a fresh stop must not already be tripped, or this proves nothing");
	const pending = abortMachine({ connector: rec.connector, om: boards("3.7.1") as never }, [stop], () => undefined);
	assert.equal(stop.stopped, true, "tripped synchronously, before the first await");
	await pending;
	assert.equal(stoppedAtSend, true);
});

test("an unknown firmware line sends NOTHING and says what the board reported — and the run is still stopped", async () => {
	for (const reported of ["3.5.4", "4.0.0", null]) {
		const rec = recorder();
		const stop = new SendStop();
		const result = await abortMachine({ connector: rec.connector, om: boards(reported) as never }, [stop], () => undefined);
		assert.deepEqual(rec.sent, [], `no form may be guessed for ${String(reported)}`);
		assert.deepEqual(result, { kind: "no-form", reported: reported ?? "" });
		assert.equal(stop.stopped, true);
	}
});

test("a send that is refused is reported with its code, and the run stays stopped", async () => {
	const stop = new SendStop();
	const rec = recorder(() => { throw new Error("Blocked — writes are not armed"); });
	const result = await abortMachine({ connector: rec.connector, om: boards("3.7.1") as never }, [stop], () => undefined);
	assert.deepEqual(result, { kind: "failed", code: "M25.1 S1", why: "Blocked — writes are not armed" });
	assert.equal(stop.stopped, true);
});

test("every abort state has a sentence, and only idle is silent", () => {
	assert.equal(abortStateText({ kind: "idle" }), "");
	assert.match(abortStateText({ kind: "sending", code: "M25.1 S1" }), /M25\.1 S1/);
	assert.match(abortStateText({ kind: "sent", code: "abort", reply: "" }), /ABORT sent/);
	assert.match(abortStateText({ kind: "sent", code: "M25.1 S1", reply: "Warning: M25.1: Command is not supported" }), /Command is not supported/);
	assert.match(abortStateText({ kind: "failed", code: "M25.1 S1", why: "HTTP 503" }), /^ABORT DID NOT REACH THE MACHINE\. IF IT IS MOVING, PRESS STOP\..*HTTP 503/);
	assert.match(abortStateText({ kind: "no-form", reported: "3.5.4" }), /^ABORT SENT NOTHING\. IF IT IS MOVING, PRESS STOP\..*3\.5\.4/);
	assert.match(abortStateText({ kind: "no-form", reported: "" }), /^ABORT SENT NOTHING\. IF IT IS MOVING, PRESS STOP\..*not reported/);
});

test("an abort's sentence is not hidden behind an older problem: the two do not share a line", () => {
	// #272: the sentence has a slot of its own on the status card, so the line
	// an older problem sits on has no ABORT source to rank against
	// (test/shaping-status-said-slot.test.ts pins the slot).
	assert.equal(statusMessageText.length, 2);
	assert.equal(statusMessageText("", "ranking failed: worker crashed"), "ranking failed: worker crashed");
});

/* ---------------------------------------- 3. a stopped run sends nothing more */

const ONE_REP: ShapingConfig = {
	envelope: { x: [50, 250], y: [50, 250] },
	defaults: { distMm: 60, speedMmS: 200, repeats: 1 },
	accelByTool: {},
};

/** A VERIFY of a zvd candidate on a machine running ei2: the one run that has
 *  a shaper to put back (#258 — a Measure leaves shaping off), so the one a
 *  skipped restore can be seen on. */
const CANDIDATE: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };

function planned(model = modelWith({ shaping: EI2_PRIOR })) {
	const plan: VerifyPlan = { kind: "verify", spec: CANDIDATE, ring: ringPlan({ repeats: 1 }) };
	const result = planProcedure(plan, freshPre({ shaping: EI2_PRIOR }), config(), NOW, RATE, priorOf(EI2_PRIOR));
	if (!result.ok) throw new Error(`fixture did not plan: ${JSON.stringify(result.refusal)}`);
	return { proc: result.proc, model };
}

test("positive control: a run nobody stops ends by sending its restore", async () => {
	const { proc, model } = planned();
	const fake = fakeBoard(model);
	const clock = testClock();
	const events = await drain(proc.run(fake.conn, () => model, { ...clock, stop: new SendStop() }));
	assert.equal(kinds(events).at(-1), "restored");
	assert.equal(fake.sent.at(-1), 'M593 P"ei2" F52 S0.075', "the operator's own shaper goes back");
});

test("a run stopped mid-way sends nothing after the stop — no next step and no restore", async () => {
	const { proc, model } = planned();
	const stop = new SendStop();
	let sentAtStop = -1;
	const fake = fakeBoard(model, {
		// The third code is inside the run's first capture step.
		onSend: (_code, nth) => { if (nth === 2) { abandonRun(stop); sentAtStop = nth + 1; } },
	});
	const clock = testClock();
	const events = await drain(proc.run(fake.conn, () => model, { ...clock, stop }));
	assert.ok(sentAtStop > 0, "the fixture must actually have stopped the run");
	assert.equal(fake.sent.length, sentAtStop, `nothing may follow the stop, got ${JSON.stringify(fake.sent.slice(sentAtStop))}`);
	assert.ok(!kinds(events).includes("restored"), "a restore that was never sent must not be reported");
	assert.notEqual(fake.sent.at(-1), 'M593 P"ei2" F52 S0.075');
});

test("a run stopped before it starts sends nothing at all", async () => {
	const { proc, model } = planned();
	const stop = new SendStop();
	abandonRun(stop);
	const fake = fakeBoard(model);
	const events = await drain(proc.run(fake.conn, () => model, { ...testClock(), stop }));
	assert.deepEqual(fake.sent, []);
	assert.deepEqual(kinds(events), []);
});

function runHarness(over: { onSend?: (code: string, nth: number) => void } = {}) {
	const model = modelWith({ shaping: EI2_PRIOR });
	const board = fakeBoard(model, { onSend: over.onSend });
	const states: MotionState[] = [];
	const clock = testClock();
	const stop = new SendStop();
	return {
		states, stop, sent: board.sent,
		deps: {
			conn: board.conn, om: () => model, cfg: () => ONE_REP, tool: 0, accel: TOOLBOARD, prefix: "t0_ring",
			report: (s: MotionState) => { states.push(s); },
			shaperStated: () => undefined,
			signal: new AbortController().signal, stop, now: clock.now, sleep: clock.sleep,
		},
	};
}

test("the runner reports a stopped run as aborted, touched and NOT restored — and never starts the second leg", async () => {
	const h = runHarness({ onSend: (_code, nth) => { if (nth === 4) abandonRun(h.stop); } });
	const result = await runMotion({ kind: "measure" }, h.deps);
	// `abandonRun` is RESET's stop, so the outcome carries RESET as its origin.
	assert.deepEqual(result.outcome, { kind: "aborted", by: "reset" });
	assert.equal(result.touched, true);
	assert.equal(result.shaper, "not-put-back");
	assert.equal(h.sent.length, 5, `nothing after the fifth code, got ${JSON.stringify(h.sent.slice(5))}`);
	const last = h.states.at(-1)!;
	assert.equal(last.kind, "ended");
	assert.equal(motionBad(last), true, "a machine left as the run had it is something to act on");
	const text = motionStateText(last);
	assert.match(text, /Dropped by RESET after/, "RESET sent the machine no stop, so it does not say Aborted");
	assert.match(text, /tool/, "the head is not given back either");
	assert.match(text, /THE SHAPER WAS NOT PUT BACK/, "the one existing sentence for a shaper left changed");
});

test("positive control: the same run, cancelled instead of stopped, ends through its restore and is not a fault", async () => {
	const abort = new AbortController();
	const h = runHarness({ onSend: (_code, nth) => { if (nth === 4) abort.abort(); } });
	const result = await runMotion({ kind: "measure" }, { ...h.deps, signal: abort.signal });
	assert.equal(result.outcome.kind, "cancelled");
	// A Measure's restore holds no shaper (#258), so the run says it left
	// shaping off — the ordinary end — where the stopped one says NOT PUT BACK.
	assert.equal(result.shaper, "left-off");
	assert.equal(motionBad(h.states.at(-1)!), false);
});

test("positive control: a VERIFY cancelled instead of stopped still puts the operator's shaper back", async () => {
	const abort = new AbortController();
	const h = runHarness({ onSend: (_code, nth) => { if (nth === 4) abort.abort(); } });
	const result = await runMotion({ kind: "verify", spec: CANDIDATE }, { ...h.deps, signal: abort.signal });
	assert.equal(result.outcome.kind, "cancelled");
	assert.equal(result.shaper, "put-back");
	assert.equal(h.sent.at(-1), 'M593 P"ei2" F52 S0.075');
});

/* ------------------------------------------------------ 4. the real service */

function serviceWith(firmwareVersion: string | null) {
	const calls: string[] = [];
	const base = stubShapingBase();
	const loud = (name: string) => async (...args: unknown[]): Promise<never> => {
		calls.push(`${name}(${args.map(String).join(", ")})`);
		throw new Error(`${name} is not part of this test`);
	};
	const connector = {
		sendCode: async (code: string): Promise<string> => { calls.push(code); return ""; },
		upload: loud("upload"), mkdir: loud("mkdir"), move: loud("move"), remove: loud("remove"),
		download: loud("download"), list: loud("list"), getFileInfo: loud("getFileInfo"), getThumbnail: loud("getThumbnail"),
	} as unknown as Connector;
	return {
		calls,
		base: { ...base, connector, om: { om: boards(firmwareVersion) } as unknown as typeof base.om },
	};
}

const RUNNING: MotionState = { kind: "running", run: "measure", step: 3, steps: 8, label: "X+ pass 1", captured: 1, expected: 4 };

for (const [version, code] of [["3.7.1", "M25.1 S1"], ["3.6.3", "abort"]] as const) {
	test(`RRF ${version}: the service's ABORT with no run in flight sends exactly ${code}`, async () => {
		await createRoot(async dispose => {
			const { calls, base } = serviceWith(version);
			const svc = shapingService(base);
			await svc.abort();
			assert.deepEqual(calls, [code]);
			assert.deepEqual(svc.abortState(), { kind: "sent", code, reply: "" });
			assert.equal(svc.motion().kind, "idle", "there was no run, so there is no run to report on");
			dispose();
		});
	});
}

test("ABORT during a run ends it at once, stops its sends, and says nothing was put back", async () => {
	await createRoot(async dispose => {
		const { calls, base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		const slot = svc.beginMotion();
		assert.ok(slot !== null);
		slot.report(RUNNING);
		assert.equal(motionBusy(svc.motion()), true, "the fixture must be mid-run before the assertion means anything");

		const pending = svc.abort();
		// Synchronously, before the board has answered anything.
		assert.equal(slot.stop.stopped, true);
		const now = svc.motion();
		assert.equal(now.kind, "ended");
		assert.equal(motionBusy(now), false);
		assert.match(motionStateText(now), /Aborted after 1 of 4 captures/);
		assert.match(motionStateText(now), /THE SHAPER WAS NOT PUT BACK/);
		await pending;
		assert.deepEqual(calls, ["M25.1 S1"], "the abort and nothing else — no restore, no tool change");

		// The run's own late report cannot overwrite what the screen now says.
		slot.report({ kind: "ended", run: "measure", outcome: { kind: "done" }, captured: 4, expected: 4, touched: true, shaper: "left-off" });
		assert.match(motionStateText(svc.motion()), /Aborted after/);
		// And the slot is free: the next run can start.
		assert.ok(svc.beginMotion() !== null);
		dispose();
	});
});

test("ABORT disarms every armed confirm", async () => {
	await createRoot(async dispose => {
		const { base } = serviceWith("3.6.3");
		const svc = shapingService(base);
		const [armed, setArmed] = createArmed<true>();
		setArmed(true);
		await svc.abort();
		assert.equal(armed(), null);
		dispose();
	});
});

test("RESET sends nothing, frees a stuck run, disarms, and clears the abort line", async () => {
	await createRoot(async dispose => {
		const { calls, base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		await svc.abort();
		calls.length = 0;
		const slot = svc.beginMotion();
		assert.ok(slot !== null);
		slot.report({ kind: "planning", run: "sweep" });
		assert.equal(svc.beginMotion(), null, "positive control: the slot really is taken, so the steps really are stuck");
		const [armed, setArmed] = createArmed<true>();
		setArmed(true);

		svc.reset();

		assert.deepEqual(calls, [], "RESET talks to the screen, never to the machine");
		assert.deepEqual(svc.motion(), { kind: "idle" });
		assert.deepEqual(svc.abortState(), { kind: "idle" });
		assert.equal(armed(), null);
		assert.equal(svc.problem(), "", "nothing was sent by a run that was only planning, so there is nothing to warn about");
		assert.ok(svc.beginMotion() !== null, "the steps can run again");
		dispose();
	});
});

test("RESET over a run that had already touched the machine stops its sends and says the shaper was not put back", () => {
	createRoot(dispose => {
		const { calls, base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		const slot = svc.beginMotion()!;
		slot.report(RUNNING);

		svc.reset();

		assert.equal(slot.stop.stopped, true, "a run the screen has let go of must not keep driving the machine");
		assert.deepEqual(calls, []);
		// The dropped run stays on screen as an ENDED run, where the run's own
		// line is read — not as a message that can scroll out of the card.
		const left = svc.motion();
		assert.equal(left.kind, "ended");
		assert.deepEqual(left.kind === "ended" ? left.outcome : null, { kind: "aborted", by: "reset" });
		assert.equal(left.kind === "ended" && left.touched && left.shaper === "not-put-back", true);
		assert.match(motionStateText(left), /Dropped by RESET after/);
		assert.match(motionStateText(left), /THE SHAPER WAS NOT PUT BACK/);
		assert.equal(svc.problem(), "");
		assert.notEqual(svc.beginMotion(), null, "an ended run is not busy: the next run can start");
		// What a dropped run measured does not arrive afterwards.
		slot.fitted([], { kind: "baseline" }, null);
		assert.equal(svc.runState().kind, "idle");
		// A second RESET clears the warning too: it is session state. (The run
		// begun just above had sent nothing, so it leaves nothing to say.)
		svc.reset();
		assert.deepEqual(svc.motion(), { kind: "idle" });
		dispose();
	});
});

test("positive control: a run nobody reset does deliver what it measured", () => {
	createRoot(dispose => {
		const { base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		const slot = svc.beginMotion()!;
		slot.fitted([], { kind: "baseline" }, null);
		assert.equal(svc.runState().kind, "fitted");
		dispose();
	});
});

test("RESET drops a measurement that is fitted but not yet saved", () => {
	// #278 replaced #254's "kept: anything measured": a fresh screen has no
	// unsaved batch. test/shaping-reset.test.ts holds the rest of that ruling.
	createRoot(dispose => {
		const { base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		svc.beginMotion()!.fitted([], { kind: "baseline" }, null);
		svc.reset();
		assert.deepEqual(svc.runState(), { kind: "idle" });
		dispose();
	});
});

test("RESET after an ABORT clears the aborted run's sentence and does not claim it dropped a run", async () => {
	await createRoot(async dispose => {
		const { calls, base } = serviceWith("3.7.1");
		const svc = shapingService(base);
		const slot = svc.beginMotion()!;
		slot.report(RUNNING);
		await svc.abort();
		assert.equal(svc.motion().kind, "ended", "the fixture must be showing the aborted run");
		assert.equal(slot.stop.stoppedBy, "abort");
		calls.length = 0;

		svc.reset();

		assert.deepEqual(svc.motion(), { kind: "idle" });
		assert.equal(svc.problem(), "", "there was no run left to drop: ABORT had already ended it");
		assert.deepEqual(calls, []);
		dispose();
	});
});

test("the reset is written where there is nothing to send with", () => {
	// `reset-sends-nothing`: the order of a reset lives in a module that is
	// handed readers and setters and no connector.
	const reset = src("shaping/screenReset.ts");
	assert.doesNotMatch(reset, /@dwc-ng\/connector/, "no connector type may enter the module");
	assert.doesNotMatch(reset, /\bconnector\s*[.:]/i, "nor a connector member");
	assert.doesNotMatch(reset, /\bsendCode\s*\(|\bupload\s*\(|\bcmd\./, "nor anything that builds or sends a code");
	// And the service's `reset` is that call alone — a statement beside it
	// would be one that can reach `base.connector`.
	const service = src("compose/shapingService.ts");
	assert.match(service, /const reset = \(\): void => resetScreen\(\{/);
});

test("red check: the reset scan would see a send if one were written there", () => {
	assert.match("\tawait conn.sendCode(cmd.shapingOff());\n", /\bsendCode\s*\(|\bupload\s*\(|\bcmd\./);
	assert.match('import type { Connector } from "@dwc-ng/connector";', /@dwc-ng\/connector/);
});

/* --------------------------------------------------------- the two buttons */

// The header's RESET and ABORT are driven as clicks in
// test/shaping-header.test.ts, against the handlers the buttons call.

test("only the service can stop a run: nothing else calls abandonRun, and the one other abortMachine caller has no run to give it", () => {
	// `SendStop` is what skips a restore, so who may trip one is the whole of
	// who may leave a machine un-restored. The header (compose/shapingHeader.ts)
	// sends an ABORT when the Lab has not loaded; it holds no `SendStop` and
	// passes an empty list, which the last assertion pins.
	const callers: string[] = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSyncDeep(dir)) {
			if (!/\.(ts|tsx)$/.test(entry)) continue;
			const rel = entry.slice(entry.indexOf("/src/") + 5);
			if (rel === "control/machineAbort.ts") continue;
			const text = readFileSync(entry, "utf8");
			if (/\b(abortMachine|abandonRun)\s*\(/.test(text)) callers.push(rel);
		}
	};
	walk(new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
	assert.deepEqual(callers.sort(), ["compose/shapingHeader.ts", "compose/shapingService.ts"]);
	const header = src("compose/shapingHeader.ts");
	assert.doesNotMatch(header, /\babandonRun\b|\bSendStop\b/);
	assert.match(header, /abortMachine\(deps\.target\(\), \[\],/);
});

import { readdirSync } from "node:fs";
import { join } from "node:path";
function readdirSyncDeep(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name).split("\\").join("/");
		if (entry.isDirectory()) out.push(...readdirSyncDeep(full));
		else out.push(full);
	}
	return out;
}
