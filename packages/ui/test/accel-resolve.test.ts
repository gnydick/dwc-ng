/**
 * One accelerometer, two firmware lines (#242).
 *
 * RRF 3.7 moved accelerometers out of `boards[].accelerometer` into
 * `sensors.accelerometers[]` and changed what M955/M956 take in P: a logical
 * accelerometer number 0-9 instead of `board.device`. The operator's stored
 * setting stays `"20.0"` on both lines, so something has to turn it into the
 * address the CONNECTED firmware accepts — `resolveAccel`, and nothing else.
 *
 * Every expected string below is taken from the firmware's documented form
 * (reference/duet-gcode.md and reference/3.7/duet-gcode.md, M955 and M956) and
 * from the layout measured on a real 3.7.1 machine on 2026-12-08: accelerometer
 * numbers 0..3 on ports `20.i2c.lis`..`23.i2c.lis`, orientation 41. None is
 * copied out of a run of the code under test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cmd } from "../src/control/commands.ts";
import { createAccelService } from "../src/compose/accelService.ts";
import { firmwareLineOf } from "../src/om/firmware.ts";
import { accelerometerOf, accelLabel, resolveAccel, type AccelTarget } from "../src/shaping/accelPresence.ts";
import { planProcedure, readSampleRate } from "../src/shaping/procedure.ts";
import { Preconditions } from "../src/shaping/preconditions.ts";
import { refusalText } from "../src/shaping/copy.ts";
import { accelStatusText, judgeAccel } from "../src/shaping/settingsDraft.ts";
import { mm } from "../src/shaping/engine/units.ts";
import type { Board, ObjectModel } from "../src/om/types.ts";
import {
	NOW, RATE, board, config, drain, fakeBoard, freshPre, modelWith, priorOf, ringPlan, targetOn, testClock,
} from "./helpers/shapingMachine.ts";

/** A toolboard whose sensor is mounted the way the real ones are (I41). */
const toolboard = (address: number): Board => ({ ...board(address, true), accelerometer: { orientation: 41, points: 0, runs: 0 } });

/** Mainboard without a sensor, toolboards 20..23 with one each. */
const FOUR_TOOLS = (): Board[] => [board(0, false), toolboard(20), toolboard(21), toolboard(22), toolboard(23)];

const resolved = (model: ObjectModel, stored: string): AccelTarget => targetOn(model, stored);
const MOVE = [{ axis: "X" as const, mm: mm(160) }, { axis: "Y" as const, mm: mm(100) }];

// --- which firmware -----------------------------------------------------------

test("the firmware line is read from the main board's reported version", () => {
	assert.equal(firmwareLineOf(modelWith({ firmware: "3.6.3" })), "3.6");
	assert.equal(firmwareLineOf(modelWith({ firmware: "3.7.1" })), "3.7");
});

test("a board that reports no usable version has no firmware line", () => {
	assert.equal(firmwareLineOf(modelWith({ firmware: null })), null);
	assert.equal(firmwareLineOf(modelWith({ boards: [] })), null);
	const odd = modelWith();
	odd.boards[0]!.firmwareVersion = "experimental";
	assert.equal(firmwareLineOf(odd), null);
});

test("only the two pinned lines are lines: every other version is unknown, never a default", () => {
	// Gabe, 2026-12-08: no de facto else. 3.6.x and 3.7.x are named; anything
	// else (older, newer, a 4.x) has no line, so no M955/M956 form is guessed.
	const reporting = (v: string) => {
		const m = modelWith();
		m.boards[0]!.firmwareVersion = v;
		return firmwareLineOf(m);
	};
	assert.equal(reporting("3.6.4"), "3.6");
	assert.equal(reporting("3.7.2"), "3.7");
	assert.equal(reporting("3.7.1+1"), "3.7");
	for (const v of ["3.5.4", "3.8.0", "4.0.0", "2.05", "3.70.0", "3.60"]) {
		assert.equal(reporting(v), null, v);
	}
});

test("the version is the MAIN board's, not an expansion board's", () => {
	const m = modelWith({ firmware: "3.6.3" });
	m.boards[1]!.firmwareVersion = "3.7.1";
	assert.equal(firmwareLineOf(m), "3.6");
});

// --- the resolver -------------------------------------------------------------

test("3.6.3: a stored address resolves to board.device when that board reports an accelerometer", () => {
	const r = resolveAccel(modelWith({ boards: FOUR_TOOLS() }), "22.0");
	assert.equal(r.ok, true);
	if (!r.ok) return;
	assert.equal(r.accel.fw, "3.6");
	if (r.accel.fw !== "3.6") return;
	assert.equal(r.accel.board, 22);
	assert.equal(r.accel.device, 0);
});

test("3.7.1: the same stored address resolves to the accelerometer NUMBER whose port is on that board", () => {
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	for (const [stored, number] of [["20.0", 0], ["21.0", 1], ["22.0", 2], ["23.0", 3]] as const) {
		const r = resolveAccel(model, stored);
		assert.equal(r.ok, true, `${stored} should resolve`);
		if (!r.ok || r.accel.fw !== "3.7") throw new Error(`${stored} did not resolve to a 3.7 address`);
		assert.equal(r.accel.number, number);
		assert.equal(r.accel.port, `${stored.split(".")[0]}.i2c.lis`);
		assert.equal(r.accel.orientation, 41);
	}
});

test("3.7.1: the number is the entry's INDEX, not its position among the configured ones", () => {
	// M955 P1 configured, P0 never: `sensors.accelerometers` is [null, {...}].
	const model = modelWith({ firmware: "3.7.1" });
	const sensors = model.sensors as unknown as { accelerometers: unknown[] };
	sensors.accelerometers = [null, sensors.accelerometers[0]];
	const r = resolveAccel(model, "20.0");
	if (!r.ok || r.accel.fw !== "3.7") throw new Error("did not resolve");
	assert.equal(r.accel.number, 1);
});

test("3.7.1: the mainboard's accelerometer is the port with no board address in front", () => {
	const r = resolveAccel(modelWith({ firmware: "3.7.1", boards: [board(0, true)] }), "0.0");
	if (!r.ok || r.accel.fw !== "3.7") throw new Error("did not resolve");
	assert.equal(r.accel.number, 0);
	assert.equal(r.accel.port, "spi.cs1+spi.cs0");
});

test("3.7.1: a tool whose board has no accelerometer entry is unresolved, never another board's number", () => {
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	assert.deepEqual(resolveAccel(model, "24.0"), { ok: false, why: { kind: "no-sensor", addr: "24.0" } });
	// The mainboard is asked for and only toolboards have one.
	assert.deepEqual(resolveAccel(model, "0.0"), { ok: false, why: { kind: "no-sensor", addr: "0.0" } });
});

test("3.7.1: a model with no sensors.accelerometers key resolves nothing", () => {
	const model = modelWith({ firmware: "3.7.1" });
	delete (model.sensors as unknown as Record<string, unknown>).accelerometers;
	assert.deepEqual(resolveAccel(model, "20.0"), { ok: false, why: { kind: "no-sensor", addr: "20.0" } });
});

test("3.7.1: boards[].accelerometer is NOT consulted, even when a stale one is present", () => {
	// A 3.6-shaped leftover on a board that says it runs 3.7.1 must not produce
	// a board.device address the firmware would refuse as "P too high".
	const model = modelWith({ firmware: "3.7.1" });
	delete (model.sensors as unknown as Record<string, unknown>).accelerometers;
	(model.boards[1] as unknown as Record<string, unknown>).accelerometer = { orientation: 41, points: 0, runs: 0 };
	assert.equal(resolveAccel(model, "20.0").ok, false);
});

test("3.7.1: an entry without a readable port or orientation is not an accelerometer", () => {
	for (const broken of [{ orientation: 41, runs: 0 }, { port: 20, orientation: 41 }, { port: "20.i2c.lis" }, { port: "20.i2c.lis", orientation: "41" }]) {
		const model = modelWith({ firmware: "3.7.1" });
		(model.sensors as unknown as Record<string, unknown>).accelerometers = [broken];
		assert.equal(resolveAccel(model, "20.0").ok, false, JSON.stringify(broken));
	}
});

test("3.6.3: the address comes from the stored text alone; a board with no accelerometer is addressed, and marked absent", () => {
	// As on main before #242: a 3.6 address was parsed from the setting and
	// never looked up, so M955 could be sent and the BOARD said what was there.
	for (const model of [modelWith({ boards: [board(0, false), board(20, false)] }), modelWith({ boards: [board(0, false)] })]) {
		const r = resolveAccel(model, "20.0");
		if (!r.ok || r.accel.fw !== "3.6") throw new Error("a parsed 3.6 address must resolve");
		assert.equal(r.accel.board, 20);
		assert.equal(r.accel.device, 0);
		assert.equal(r.present, false);
	}
	// Positive control: the same read says present when the board has one.
	const there = resolveAccel(modelWith(), "20.0");
	assert.equal(there.ok && there.present, true);
});

test("3.6.3: sensors.accelerometers is NOT consulted", () => {
	const model = modelWith({ boards: [board(0, false), board(20, false)] });
	(model.sensors as unknown as Record<string, unknown>).accelerometers = [{ port: "20.i2c.lis", orientation: 41, points: 0, runs: 0 }];
	const r = resolveAccel(model, "20.0");
	assert.equal(r.ok && r.present, false);
});

test("3.6.3: a device other than 0 is addressed as stored, as on main", () => {
	const model = modelWith();
	const r = resolveAccel(model, "20.1");
	if (!r.ok || r.accel.fw !== "3.6") throw new Error("20.1 must resolve on 3.6");
	assert.equal(r.accel.device, 1);
	assert.equal(r.present, true);
	assert.equal(cmd.accelConfig(r.accel), "M955 P20.1");
});

test("3.7.1: a device other than 0 is refused, never resolved to the board's sensor", () => {
	// RRF 3.7 has one accelerometer per board, so "20.1" names nothing there.
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	assert.deepEqual(resolveAccel(model, "20.1"), { ok: false, why: { kind: "one-per-board", stored: "20.1", board: 20 } });
	// ...whether or not that board has a sensor at all.
	assert.deepEqual(resolveAccel(model, "24.3"), { ok: false, why: { kind: "one-per-board", stored: "24.3", board: 24 } });
	// Positive control: device 0 on the same board still resolves.
	assert.equal(resolveAccel(model, "20.0").ok, true);
});

test("no entry, a malformed entry and an unknown firmware are three different answers", () => {
	assert.deepEqual(resolveAccel(modelWith(), undefined), { ok: false, why: { kind: "unmapped" } });
	for (const bad of ["", "20", "20.", ".0", "a.b", "20.0.0", " 20.0", "127.0", "999.0", "-1.0"]) {
		assert.deepEqual(resolveAccel(modelWith(), bad), { ok: false, why: { kind: "malformed", stored: bad } }, JSON.stringify(bad));
	}
	assert.deepEqual(
		resolveAccel(modelWith({ firmware: null }), "20.0"),
		{ ok: false, why: { kind: "firmware-unknown", reported: "" } },
	);
});

test("an unknown firmware resolves nothing even when both shapes are present", () => {
	// Guessing the form from which key happens to exist is exactly what must
	// not happen: the board's reported version is the only evidence.
	const model = modelWith({ firmware: null });
	(model.sensors as unknown as Record<string, unknown>).accelerometers = [{ port: "20.i2c.lis", orientation: 41, points: 0, runs: 0 }];
	assert.equal(resolveAccel(model, "20.0").ok, false);
});

// --- the live entry behind an address -------------------------------------------

test("accelerometerOf reads the run counter from wherever this firmware keeps it", () => {
	for (const firmware of ["3.6.3", "3.7.1"] as const) {
		const model = modelWith({ firmware, boards: [board(0, false), board(20, true, 7)] });
		assert.equal(accelerometerOf(model, resolved(model, "20.0"))?.runs, 7, firmware);
	}
});

test("an address minted on one firmware line finds nothing on a model of the other", () => {
	const on36 = resolved(modelWith({ firmware: "3.6.3" }), "20.0");
	const on37 = resolved(modelWith({ firmware: "3.7.1" }), "20.0");
	assert.equal(accelerometerOf(modelWith({ firmware: "3.7.1" }), on36), null);
	assert.equal(accelerometerOf(modelWith({ firmware: "3.6.3" }), on37), null);
	// ...and so the run's own gate refuses before anything is sent.
	const read = Preconditions.read(modelWith({ firmware: "3.7.1" }), config(), on36, NOW);
	assert.equal(read.ok, false);
});

test("3.7.1: a number that has been re-pointed at another port is no longer this address", () => {
	const model = modelWith({ firmware: "3.7.1" });
	const target = resolved(model, "20.0");
	(model.sensors as unknown as { accelerometers: Array<{ port: string }> }).accelerometers[0]!.port = "21.i2c.lis";
	assert.equal(accelerometerOf(model, target), null);
});

// --- the builders, at both versions ---------------------------------------------

test("3.6.3 builders keep the board.device forms exactly", () => {
	const t = resolved(modelWith({ boards: FOUR_TOOLS() }), "20.0");
	assert.equal(cmd.accelConfig(t), "M955 P20.0");
	assert.equal(cmd.accelRate(t, 1344, 10), "M955 P20.0 S1344 R10");
	assert.equal(cmd.captureMove(t, 1500, 2, "ring_Xp0.csv", MOVE, 12000), 'M956 P20.0 S1500 A2 F"ring_Xp0.csv"\nG1 X160 Y100 F12000');
	// The mainboard's bare spelling.
	const main = resolved(modelWith({ boards: [board(0, true)] }), "0.0");
	assert.equal(cmd.accelConfig(main), "M955 P0");
});

test("3.7.1 report: P is the accelerometer number and nothing else is sent", () => {
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	assert.equal(cmd.accelConfig(resolved(model, "20.0")), "M955 P0");
	assert.equal(cmd.accelConfig(resolved(model, "23.0")), "M955 P3");
});

test("3.7.1 set: carries C (the port) and I (the orientation already on the board), then S and R", () => {
	// Without C a 3.7 board only REPORTS, so a set that omitted it would look
	// accepted and change nothing; and C re-declares the sensor, so I has to be
	// re-sent or the orientation would fall back to the default.
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	assert.equal(cmd.accelRate(resolved(model, "20.0"), 1344, 10), 'M955 P0 C"20.i2c.lis" I41 S1344 R10');
	assert.equal(cmd.accelRate(resolved(model, "22.0"), 5376, 8), 'M955 P2 C"22.i2c.lis" I41 S5376 R8');
});

test("3.7.1 capture: M956 P is the accelerometer number, fused with its move", () => {
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	assert.equal(
		cmd.captureMove(resolved(model, "21.0"), 1500, 2, "ring_Xp0.csv", MOVE, 12000),
		'M956 P1 S1500 A2 F"ring_Xp0.csv"\nG1 X160 Y100 F12000',
	);
});

test("no 3.7.1 command carries the 3.6 board.device form", () => {
	const model = modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() });
	const t = resolved(model, "20.0");
	for (const line of [cmd.accelConfig(t), cmd.accelRate(t, 1344, 10), cmd.captureMove(t, 1500, 2, "a.csv", MOVE, 12000)]) {
		assert.doesNotMatch(line, /P\d+\.\d/, line);
	}
	// Positive control: the same pattern DOES see the 3.6 form.
	assert.match(cmd.accelConfig(resolved(modelWith(), "20.0")), /P\d+\.\d/);
});

test("an address is only obtainable from the resolver (compile-time)", () => {
	// These lines are the test: each must be a type error. If the address type
	// became a plain object, `tsc -b` would report an unused @ts-expect-error.
	// @ts-expect-error a hand-written 3.7 address is not an AccelTarget
	const forged37: AccelTarget = { fw: "3.7", number: 0, port: "20.i2c.lis", orientation: 41, board: 20 };
	// @ts-expect-error a hand-written 3.6 address is not an AccelTarget
	const forged36: AccelTarget = { fw: "3.6", board: 20, device: 0 };
	// @ts-expect-error the old spelling, a bare string, is not one either
	const asText: AccelTarget = "20.0";
	assert.ok(forged37 !== undefined && forged36 !== undefined && asText !== undefined);
});

test("the label names the sensor the way its firmware does", () => {
	assert.equal(accelLabel(resolved(modelWith(), "20.0")), "20.0");
	assert.equal(accelLabel(resolved(modelWith({ boards: [board(0, true)] }), "0.0")), "0");
	assert.equal(accelLabel(resolved(modelWith({ firmware: "3.7.1" }), "20.0")), "0 (20.i2c.lis)");
});

// --- an unresolved setting is said out loud ----------------------------------------

test("the run gate reports each unresolved case in words, after the machine's own refusals", () => {
	const said = (model: ObjectModel, stored: string | undefined): string => {
		const r = Preconditions.read(model, config(), resolveAccel(model, stored), NOW);
		if (r.ok) throw new Error("expected a refusal");
		return refusalText(r.refusal);
	};
	// 3.7.1, tool mapped to a board with no accelerometer entry.
	assert.equal(said(modelWith({ firmware: "3.7.1" }), "21.0"), "no accelerometer at 21.0 — check Settings › Input shaping");
	assert.equal(
		said(modelWith({ firmware: "3.7.1" }), "20.1"),
		"RRF 3.7 has one accelerometer per board — set 20.0, not 20.1, in Settings › Input shaping",
	);
	// 3.6.3: the sentences main gave. The address is spelled as M955 takes it,
	// so the mainboard's own sensor is the bare 0.
	assert.equal(said(modelWith(), "21.0"), "no accelerometer at 21.0 — check Settings › Input shaping");
	assert.equal(said(modelWith(), "0.0"), "no accelerometer at 0 — check Settings › Input shaping");
	assert.equal(said(modelWith(), "21.1"), "no accelerometer at 21.1 — check Settings › Input shaping");
	assert.equal(said(modelWith({ firmware: null }), "20.0"), "the board has not reported its firmware version yet");
	const odd = modelWith();
	odd.boards[0]!.firmwareVersion = "experimental";
	assert.equal(said(odd, "20.0"), 'firmware version "experimental" is not one this build can read');
	assert.equal(said(modelWith(), undefined), "no accelerometer chosen for this tool — pick one in Settings › Input shaping");
	// A busy machine says so first, whatever the sensor's state.
	assert.equal(said(modelWith({ firmware: null, status: "processing" }), "20.0"), "machine is busy (processing)");
});

test("the settings row tells a missing sensor from an unknown firmware", () => {
	const row = (model: ObjectModel, stored: string): string =>
		accelStatusText(judgeAccel(stored, null, stored, resolveAccel(model, stored)));
	assert.equal(row(modelWith({ firmware: "3.7.1" }), "20.0"), "");
	assert.equal(row(modelWith({ firmware: "3.7.1" }), "21.0"), "no sensor at 21.0");
	assert.equal(row(modelWith({ firmware: "3.6.3" }), "20.0"), "");
	assert.equal(row(modelWith({ firmware: null }), "20.0"), "firmware version not reported");
	assert.equal(row(modelWith({ firmware: "3.6.3" }), "21.0"), "no sensor at 21.0");
	assert.equal(row(modelWith({ firmware: "3.6.3" }), "20.1"), "");
	assert.equal(row(modelWith({ firmware: "3.7.1" }), "20.1"), "RRF 3.7: one per board, use 20.0");
});

test("a stored address that is not board.device reads as no sensor there, as on main", () => {
	// The store refuses such text, so this is a config written some other way.
	// Main judged it "no sensor at <text>"; the row is not a commit refusal.
	for (const firmware of ["3.6.3", "3.7.1"] as const) {
		for (const bad of ["20", "nonsense", "127.0"]) {
			const model = modelWith({ firmware });
			const status = judgeAccel(bad, null, bad, resolveAccel(model, bad));
			assert.deepEqual(status, { kind: "no-sensor", addr: bad }, `${firmware} ${bad}`);
			assert.equal(accelStatusText(status), `no sensor at ${bad}`);
		}
	}
});

// --- the accel service (Settings › Accelerometers, the Lab's readout) ---------------

/** The service over a fixture machine, with a connector that records the wire. */
function serviceOn(model: ObjectModel, accelByTool: Record<number, string>, reply: string) {
	const sent: string[] = [];
	const base = {
		om: { om: model },
		config: { config: { shaping: { accelByTool } } },
		connector: { sendCode: async (code: unknown): Promise<string> => { sent.push(String(code)); return reply; } },
		// Connected, and nobody has said it wants the reports: so the service
		// asks for nothing itself, and every send below is the call under test.
		connected: () => true,
	} as unknown as Parameters<typeof createAccelService>[0];
	return { sent, svc: createAccelService(base) };
}

/** The real 3.7.1 reply to `M955 P0`, read off the printer on 2026-12-08. */
const REPLY_37 = "Accelerometer 0 on board 20 type LIS3DH with orientation 41 samples at 1344Hz with 10-bit resolution";

test("3.7.1: Read asks M955 P<number> and the real 3.7.1 reply parses", async () => {
	const { sent, svc } = serviceOn(modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() }), { 0: "20.0", 2: "22.0" }, REPLY_37);
	await svc.readAccel(2);
	assert.deepEqual(sent, ["M955 P2"]);
	const report = svc.accelReportFor(2);
	assert.ok(report !== null && report.known);
	assert.equal(report.sampleRateHz, 1344);
	assert.equal(report.bits, 10);
	assert.equal(report.sensor, "LIS3DH");
});

test("3.7.1: Set sends the C/I form, then reads back with P alone", async () => {
	const { sent, svc } = serviceOn(modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() }), { 1: "21.0" }, REPLY_37);
	await svc.setAccelRate(1, 1344, 10);
	assert.deepEqual(sent, ['M955 P1 C"21.i2c.lis" I41 S1344 R10', "M955 P1"]);
});

test("3.6.3: Read and Set keep the board.device forms", async () => {
	const { sent, svc } = serviceOn(modelWith({ boards: FOUR_TOOLS() }), { 1: "21.0" }, "");
	await svc.readAccel(1);
	await svc.setAccelRate(1, 1344, 10);
	assert.deepEqual(sent, ["M955 P21.0", "M955 P21.0 S1344 R10", "M955 P21.0"]);
});

test("3.6.3: Read and Set go to a parsed address whatever the object model reports, and show the board's reply", async () => {
	// Main's behaviour: no board 21 in the model, no accelerometer anywhere —
	// M955 P21.0 is still sent and the board's own words are what is shown.
	const refusal = "Error: M955: Accelerometer 21.0 not found";
	const { sent, svc } = serviceOn(modelWith({ boards: [board(0, false)] }), { 1: "21.0", 2: "22.1" }, refusal);
	assert.notEqual(svc.accelFor(1), null);
	await svc.readAccel(1);
	assert.deepEqual(sent, ["M955 P21.0"]);
	assert.deepEqual(svc.accelReportFor(1), { known: false, raw: refusal });
	await svc.setAccelRate(2, 1344, 10);
	assert.deepEqual(sent, ["M955 P21.0", "M955 P22.1 S1344 R10", "M955 P22.1"]);
});

test("3.7.1: a stored device other than 0 sends NOTHING", async () => {
	const { sent, svc } = serviceOn(modelWith({ firmware: "3.7.1", boards: FOUR_TOOLS() }), { 0: "20.1", 1: "21.0" }, REPLY_37);
	await svc.readAccel(0);
	await svc.setAccelRate(0, 1344, 10);
	assert.deepEqual(sent, []);
	assert.equal(svc.accelFor(0), null);
	// Positive control: the recorder does see a send for device 0.
	await svc.readAccel(1);
	assert.deepEqual(sent, ["M955 P1"]);
});

test("a tool whose setting does not resolve sends NOTHING, on either firmware", async () => {
	// 3.6.3 resolves any parsed address (above), so its unresolved case is text
	// that does not parse; 3.7.1 and an unknown firmware also refuse a board
	// with no sensor entry.
	for (const [firmware, stored] of [["3.6.3", "24"], ["3.7.1", "24.0"], [null, "24.0"]] as const) {
		const { sent, svc } = serviceOn(modelWith({ firmware }), { 0: stored }, "");
		await svc.readAccel(0);
		await svc.setAccelRate(0, 1344, 10);
		await svc.readAccel(3);
		assert.deepEqual(sent, [], String(firmware));
		assert.equal(svc.accelFor(0), null);
		assert.equal(svc.accelResolution(0).ok, false);
	}
});

// --- the procedure's wire, at both versions ---------------------------------------

const ringWire = (p: string): string[] => [
	// The approach to the plan's start (#256); the fixture head is already there.
	"G90", "G1 X100 Y100 F12000", "M400",
	'M593 P"none"',
	"G90", "G1 X100 Y100 F12000", "M400", "G4 P500",
	`M956 P${p} S1508 A2 F"ring_Xp0.csv"\nG1 X160 Y100 F12000`,
	"M400", "G4 P731",
	"G90", "G1 X160 Y100 F12000", "M400", "G4 P500",
	`M956 P${p} S1508 A2 F"ring_Xm0.csv"\nG1 X100 Y100 F12000`,
	"M400", "G4 P731",
	// The restore's return to where the head was found.
	"G90", "G1 X100 Y100 F12000", "M400",
];

for (const [firmware, p] of [["3.6.3", "20.0"], ["3.7.1", "0"]] as const) {
	test(`${firmware}: a one-repeat ring puts M956 P${p} on the wire and completes`, async () => {
		const model = modelWith({ firmware });
		const planned = planProcedure(ringPlan({ repeats: 1 }), freshPre({ firmware }), config(), NOW, RATE, priorOf());
		if (!planned.ok) throw new Error(`fixture refused: ${JSON.stringify(planned.refusal)}`);
		const fake = fakeBoard(model);
		const events = await drain(planned.proc.run(fake.conn, () => model, testClock()));
		assert.deepEqual(fake.sent, ringWire(p));
		// The run counter is read from this firmware's home for it; a run that
		// could not find it would end in a failure, not in `done`.
		assert.deepEqual(events.map((e) => e.kind), ["step", "step", "step", "capture", "step", "capture", "done", "restored"]);
	});

	test(`${firmware}: the sampling rate is asked for with M955 P${p}`, async () => {
		const model = modelWith({ firmware });
		const fake = fakeBoard(model);
		const rate = await readSampleRate(fake.conn, targetOn(model));
		assert.deepEqual(fake.sent, [`M955 P${p}`]);
		assert.notEqual(rate, null);
	});
}
