/**
 * The mock at both pinned firmware lines (GIT_238).
 *
 * Every 3.7 shape is asserted at BOTH versions: the 3.6.3 half of each test is
 * the positive control for the 3.7.1 half (and the other way round) — a switch
 * that did nothing, or one that leaked into the 3.6.3 mode, fails one of them.
 *
 * Where the expectation comes from, per shape:
 *  - `rr_model` (standalone) views follow the FIRMWARE: the RRF changelog
 *    "Object model changes since 3.6.3" (RRF wiki, Changelog-RRF-3.x, 3.7.0 and
 *    3.7.1) and the object-model tables in the RRF source at tag 3.7.1.
 *  - the stored, DSF-shaped model follows the real 3.7.1 capture of Gabe's
 *    machine (captures/om-snapshot-3.7.1-2026-12-08.json) and
 *    reference/3.7/objectmodel.
 *  - M955/M956 replies are the texts in RRF 3.7.1
 *    src/Accelerometers/Accelerometers.cpp and the tool-board firmware's
 *    AccelerometerHandler.cpp, framed as "Error: M955: ..." by GCodes2.cpp
 *    HandleResult.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Machine } from "../src/machine.ts";
import { loadCaptureFile } from "../src/capture.ts";
import { createBaseModel, type Om } from "../src/snapshot.ts";
import { scenarios } from "../src/scenarios/index.ts";
import { FIRMWARE_VERSIONS, parseFirmwareVersion, type FirmwareVersion } from "../src/firmware.ts";
import { buildModelResponse } from "../src/model-query.ts";
import { fetchStitched, startMock } from "./helpers.ts";

const CAPTURE_363 = new URL("../captures/om-snapshot-2026-07-12.json", import.meta.url);
const CAPTURE_371 = new URL("../captures/om-snapshot-3.7.1-2026-12-08.json", import.meta.url);

/** A machine at one firmware; `model` defaults to the synthetic base board. */
function machineAt(firmware: FirmwareVersion, model?: Om, scenario = "idle"): Machine {
	return new Machine(scenarios[scenario], model, undefined, undefined, undefined, firmware);
}

/** What a standalone client gets for one key — every array in ONE chunk. */
function rr(m: Machine, key: string, flags: string): any {
	return buildModelResponse(m, key, flags, 1000).result;
}

/** The PollConnector's full-fetch flags, and the same without each letter. */
const FULL = "d99vno";
const NOT_OBSOLETE = "d99vn";
const NOT_VERBOSE = "d99no";

// --- the version is a closed value -------------------------------------------

test("the firmware version is one of exactly the two pinned lines", () => {
	assert.deepEqual([...FIRMWARE_VERSIONS], ["3.6.3", "3.7.1"]);
	assert.equal(parseFirmwareVersion("3.6.3"), "3.6.3");
	assert.equal(parseFirmwareVersion("3.7.1"), "3.7.1");
	for (const unknown of ["3.7", "3.7.0", "3.8.0", "", "latest"]) {
		assert.throws(() => parseFirmwareVersion(unknown), /3\.6\.3.*3\.7\.1/, `"${unknown}" must be refused`);
	}
});

test("a machine is 3.6.3 unless it is told otherwise", () => {
	const m = new Machine(scenarios["idle"]);
	assert.equal(m.firmware, "3.6.3");
	assert.equal(m.om.boards[0].firmwareVersion, "3.6.3");
});

test("a 3.7-shaped model is refused in 3.6.3 mode, not served as 3.6.3", () => {
	assert.throws(() => machineAt("3.6.3", loadCaptureFile(CAPTURE_371)), /3\.7.*--firmware 3\.7\.1/);
	// Positive control: the same model is accepted at its own version.
	assert.equal(machineAt("3.7.1", loadCaptureFile(CAPTURE_371)).firmware, "3.7.1");
});

// --- scope 2: every board reports the mode's version -------------------------

test("3.7.1: every board reports firmwareVersion 3.7.1, whatever the capture said", () => {
	const before = loadCaptureFile(CAPTURE_363).boards.map((b: Om) => b.firmwareVersion);
	assert.ok(before.includes("3.6.3+1"), "the 3.6.3 capture's tool boards report 3.6.3+1");
	for (const model of [undefined, loadCaptureFile(CAPTURE_363), loadCaptureFile(CAPTURE_371)]) {
		const m = machineAt("3.7.1", model);
		assert.deepEqual(
			[...new Set(m.om.boards.map((b: Om) => b.firmwareVersion))],
			["3.7.1"],
		);
	}
});

test("3.6.3: board versions are served exactly as captured", () => {
	const m = machineAt("3.6.3", loadCaptureFile(CAPTURE_363));
	assert.deepEqual(
		m.om.boards.map((b: Om) => b.firmwareVersion),
		["3.6.3", "3.6.3", "3.6.3+1", "3.6.3+1", "3.6.3+1", "3.6.3+1"],
	);
});

// --- scope 3: heat.bedHeaterMapping / chamberHeaterMapping --------------------

test("3.7.1: heat reports the heater MAPPINGS; the old arrays are obsolete-only", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363), loadCaptureFile(CAPTURE_371)]) {
		const m = machineAt("3.7.1", model);
		const heat = rr(m, "heat", NOT_OBSOLETE);
		// One slot, one heater: the real 3.7.1 board reports [[0]] and [].
		assert.deepEqual(heat.bedHeaterMapping, [[0]]);
		assert.deepEqual(heat.chamberHeaterMapping, []);
		assert.ok(!("bedHeaters" in heat), "bedHeaters is flagged obsolete in 3.7 (Heat.cpp:141)");
		assert.ok(!("chamberHeaters" in heat), "chamberHeaters is flagged obsolete in 3.7 (Heat.cpp:143)");
		// With `o` the firmware still reports them.
		const withObsolete = rr(m, "heat", FULL);
		assert.ok(Array.isArray(withObsolete.bedHeaters));
		assert.deepEqual(withObsolete.bedHeaterMapping, [[0]]);
	}
});

test("3.6.3: heat reports bedHeaters / chamberHeaters and no mapping", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363)]) {
		const heat = rr(machineAt("3.6.3", model), "heat", NOT_OBSOLETE);
		assert.ok(Array.isArray(heat.bedHeaters));
		assert.equal(heat.bedHeaters[0], 0);
		assert.ok(Array.isArray(heat.chamberHeaters));
		assert.ok(!("bedHeaterMapping" in heat));
		assert.ok(!("chamberHeaterMapping" in heat));
	}
});

test("the bed still heats at both versions (M140 finds the bed heater)", () => {
	for (const firmware of FIRMWARE_VERSIONS) {
		const m = machineAt(firmware);
		assert.equal(m.execute("M140 S60"), "");
		assert.equal(m.om.heat.heaters[0].active, 60);
		assert.equal(m.om.heat.heaters[0].state, "active");
		// The bed time constant is the slow one: after 20 s a bed is far from
		// target where a hotend would be most of the way there.
		m.advance(20_000);
		assert.ok(m.om.heat.heaters[0].current < 40, `bed at ${m.om.heat.heaters[0].current} heated like a hotend`);
	}
});

test("3.6.3: M190 addresses bed SLOT 0 as it did before the branch, empty or not", () => {
	// Regression pin of the pre-GIT_238 handler, `heat.heaters[heat.bedHeaters[0]]`:
	// it reads slot 0 and nothing else, so with slot 0 empty (-1) there is no
	// heater to set and the command fails. It never went looking for a later slot.
	const model = createBaseModel();
	model.heat.bedHeaters = [-1, 0];
	const old = machineAt("3.6.3", structuredClone(model));
	assert.throws(() => old.execute("M190 S60"), TypeError);
	assert.equal(old.om.heat.heaters[0].active, 0, "M190 reached past the empty slot 0 to heater 0");
	assert.equal(old.om.heat.heaters[0].state, "off");
	// Positive control: 3.7.1 reports the same board as [[], [0]] and M190 has
	// one bed heater to find there.
	const current = machineAt("3.7.1", structuredClone(model));
	assert.deepEqual(current.om.heat.bedHeaterMapping, [[], [0]]);
	assert.equal(current.execute("M190 S60"), "");
	assert.equal(current.om.heat.heaters[0].active, 60);
	// And the default board (slot 0 in use) heats in 3.6.3 mode.
	const plain = machineAt("3.6.3");
	assert.equal(plain.execute("M190 S60"), "");
	assert.equal(plain.om.heat.heaters[0].active, 60);
});

// --- scope 3: sensors.accelerometers[] ---------------------------------------

test("3.7.1: accelerometers live in sensors.accelerometers[], not on the boards", () => {
	const real = JSON.parse(readFileSync(CAPTURE_371, "utf8")).sensors.accelerometers;
	// The fields reference/3.7/objectmodel/src/sensors/Accelerometer.ts declares.
	assert.deepEqual(Object.keys(real[0]).sort(), ["orientation", "points", "port", "resolution", "runs", "samplingRate"]);

	// The 3.6.3 capture is the SAME machine, so converting it must land on
	// what the real board reported after the upgrade.
	const upgraded = machineAt("3.7.1", loadCaptureFile(CAPTURE_363));
	assert.deepEqual(rr(upgraded, "sensors", FULL).accelerometers, real);
	assert.deepEqual(rr(machineAt("3.7.1", loadCaptureFile(CAPTURE_371)), "sensors", FULL).accelerometers, real);
	for (const board of rr(upgraded, "boards", FULL)) {
		assert.ok(!("accelerometer" in board), `board ${board.canAddress} still has an accelerometer key`);
	}
	// A board with none configured reports an empty array.
	assert.deepEqual(rr(machineAt("3.7.1"), "sensors", FULL).accelerometers, []);
});

test("3.6.3: accelerometers live on boards[].accelerometer and sensors has no list", () => {
	const m = machineAt("3.6.3", loadCaptureFile(CAPTURE_363));
	const boards = rr(m, "boards", FULL);
	assert.deepEqual(boards.find((b: Om) => b.canAddress === 20).accelerometer, { orientation: 41, points: 0, runs: 0 });
	assert.ok(!("accelerometers" in rr(m, "sensors", FULL)));
});

test("the shaping scenario leaves an accelerometer where each firmware reports one", () => {
	const old = machineAt("3.6.3", undefined, "shaping");
	assert.deepEqual(old.om.boards[0].accelerometer, { orientation: 41, points: 0, runs: 0 });
	assert.ok(!("accelerometers" in old.om.sensors));

	const now = machineAt("3.7.1", undefined, "shaping");
	assert.ok(!("accelerometer" in now.om.boards[0]));
	assert.equal(now.om.sensors.accelerometers.length, 1);
	assert.equal(now.om.sensors.accelerometers[0].orientation, 41);
	assert.equal(now.om.sensors.accelerometers[0].runs, 0);
});

// --- scope 3: move.motionSystems[] -------------------------------------------

/** Changelog "Added move.motionSystems[]"; reference/3.7/objectmodel/src/move/MotionSystem.ts:17-30. */
const MOTION_SYSTEM_FIELDS = [
	"currentMove", "currentObject", "currentTool", "nextTool", "previousTool",
	"printingAcceleration", "restorePoints", "rotation", "speedFactor",
	"travelAcceleration", "userPosition", "virtualEPos", "workplaceNumber",
];
const MOTION_SYSTEM_MOVE_FIELDS = [
	"acceleration", "deceleration", "distance", "duration", "extrusionRate",
	"filePosition", "requestedSpeed", "topSpeed",
];

test("3.7.1: move.motionSystems[] has one element with the 3.7 fields", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363), loadCaptureFile(CAPTURE_371)]) {
		const systems = rr(machineAt("3.7.1", model), "move", FULL).motionSystems;
		assert.equal(systems.length, 1);
		assert.deepEqual(Object.keys(systems[0]).sort(), MOTION_SYSTEM_FIELDS);
		assert.deepEqual(Object.keys(systems[0].currentMove).sort(), MOTION_SYSTEM_MOVE_FIELDS);
	}
});

test("3.6.3: move has no motionSystems", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363)]) {
		assert.ok(!("motionSystems" in rr(machineAt("3.6.3", model), "move", FULL)));
	}
});

test("3.7.1: motionSystems[0] cannot disagree with the fields it mirrors", () => {
	const m = machineAt("3.7.1");
	// The base model starts with T0 selected.
	assert.equal(m.om.move.motionSystems[0].currentTool, 0);
	m.execute("T-1");
	m.execute("M220 S50");
	m.execute("G28");
	m.execute("G1 X42 F6000");
	const move = rr(m, "move", FULL);
	const state = rr(m, "state", FULL);
	const system = move.motionSystems[0];
	assert.equal(state.currentTool, -1);
	assert.equal(system.currentTool, state.currentTool);
	assert.equal(system.previousTool, state.previousTool);
	assert.equal(move.speedFactor, 0.5);
	assert.equal(system.speedFactor, move.speedFactor);
	assert.equal(move.axes[0].userPosition, 42);
	assert.deepEqual(system.userPosition, move.axes.map((a: Om) => a.userPosition));
	// And a reset re-clones the model: the mirror must survive that.
	m.reset();
	m.execute("M220 S80");
	assert.equal(m.om.move.motionSystems[0].speedFactor, 0.8);
});

// M204 (GIT_250). Parameters: reference/duet-gcode.md "M204: Set printing and
// travel accelerations" — P printing, T travel, S both (deprecated). 3.7 says
// it sets them "for the current motion system" (reference/3.7/duet-gcode.md).
test("M204 T and P set the accelerations; on 3.7.1 motionSystems[0] reports them too", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_371)]) {
		const m = machineAt("3.7.1", model);
		const before = rr(m, "move", FULL);
		assert.notEqual(before.motionSystems[0].travelAcceleration, 4321, "positive control: not already the value sent");
		const seq = m.seqs.move ?? 0;
		assert.equal(m.execute("M204 T4321"), "");
		assert.ok((m.seqs.move ?? 0) > seq, "a seqs-driven client must be told move changed");
		let move = rr(m, "move", FULL);
		assert.equal(move.motionSystems[0].travelAcceleration, 4321);
		assert.equal(move.travelAcceleration, 4321, "the obsolete field tracks it, as measured on the real 3.7.1 board");
		assert.equal(move.motionSystems[0].printingAcceleration, before.motionSystems[0].printingAcceleration, "T leaves P alone");
		m.execute("M204 P1500 T2500");
		move = rr(m, "move", FULL);
		assert.equal(move.motionSystems[0].printingAcceleration, 1500);
		assert.equal(move.motionSystems[0].travelAcceleration, 2500);
		m.execute("M204 S900");
		move = rr(m, "move", FULL);
		assert.deepEqual(
			[move.motionSystems[0].printingAcceleration, move.motionSystems[0].travelAcceleration], [900, 900]);
	}
});

test("M204 on 3.6.3 sets move.travelAcceleration and still makes no motionSystems", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363)]) {
		const m = machineAt("3.6.3", model);
		m.execute("M204 T4321 P1234");
		const move = rr(m, "move", FULL);
		assert.equal(move.travelAcceleration, 4321);
		assert.equal(move.printingAcceleration, 1234);
		assert.ok(!("motionSystems" in move));
	}
});

test("M204 with no parameter changes nothing", () => {
	const m = machineAt("3.7.1");
	const before = rr(m, "move", FULL).motionSystems[0].travelAcceleration;
	const seq = m.seqs.move;
	m.execute("M204");
	assert.equal(rr(m, "move", FULL).motionSystems[0].travelAcceleration, before);
	assert.equal(m.seqs.move, seq);
});

// --- scope 3: kinematics names ------------------------------------------------

test("kinematics names: 3.7.1 firmware reports the normalised ones, 3.6.3 the old ones", () => {
	// reference/objectmodel/src/move/kinematics/KinematicsBase.ts:3-17 (3.6
	// spellings) against RRF 3.7.1 src/Movement/Kinematics/Kinematics.h:25-39.
	const renamed: Array<[string, string]> = [
		["delta", "linearDelta"],
		["Rotary delta", "rotaryDelta"],
		["Scara", "scara"],
		["FiveBarScara", "fiveBarScara"],
		["Hangprinter", "hangprinter"],
		["Polar", "polar"],
		["coreXY", "coreXY"],
		["cartesian", "cartesian"],
	];
	for (const [old, normalised] of renamed) {
		const model = createBaseModel();
		model.move.kinematics.name = old;
		assert.equal(rr(machineAt("3.6.3", structuredClone(model)), "move", FULL).kinematics.name, old);
		const m = machineAt("3.7.1", structuredClone(model));
		assert.equal(rr(m, "move", FULL).kinematics.name, normalised);
		assert.equal(rr(m, "move.kinematics", FULL).name, normalised);
		assert.equal(rr(m, "move.kinematics.name", FULL), normalised);
	}
});

// --- scope 3: boards[0].maxHeaters -------------------------------------------

test("3.7.1: rr_model boards[0] has no maxHeaters; 3.6.3 still has it", () => {
	for (const model of [undefined, loadCaptureFile(CAPTURE_363), loadCaptureFile(CAPTURE_371)]) {
		assert.ok(!("maxHeaters" in rr(machineAt("3.7.1", model), "boards", FULL)[0]));
	}
	for (const model of [undefined, loadCaptureFile(CAPTURE_363)]) {
		assert.ok("maxHeaters" in rr(machineAt("3.6.3", model), "boards", FULL)[0]);
	}
});

// --- scope 3: fans[].thermostatic.heaters ------------------------------------

test("3.7.1: fans[].thermostatic has no heaters; 3.6.3 serves the capture's", () => {
	const old = rr(machineAt("3.6.3", loadCaptureFile(CAPTURE_363)), "fans", FULL);
	assert.deepEqual(old[0].thermostatic.heaters, [1]);
	for (const model of [loadCaptureFile(CAPTURE_363), loadCaptureFile(CAPTURE_371)]) {
		const fans = rr(machineAt("3.7.1", model), "fans", FULL);
		for (const fan of fans.filter((f: Om | null) => f !== null)) {
			assert.deepEqual(Object.keys(fan.thermostatic).sort(), ["highTemperature", "lowTemperature", "sensors"]);
		}
		assert.deepEqual(fans[0].thermostatic.sensors, [1]);
	}
});

// --- scope 3: move.extruders[].pressAdv --------------------------------------

test("3.7.1: extruders report pressAdv, and pressureAdvance only as obsolete", () => {
	const m = machineAt("3.7.1");
	const full = rr(m, "move", FULL).extruders[0];
	// The base board has M572 S0.04; pressureAdvance equals pressAdv.k0
	// (changelog), and single-slope reports d as null.
	assert.deepEqual(full.pressAdv, { d: null, k0: 0.04, k1: 0.04 });
	assert.equal(full.pressureAdvance, 0.04);
	const plain = rr(m, "move", NOT_OBSOLETE).extruders[0];
	assert.deepEqual(plain.pressAdv, { d: null, k0: 0.04, k1: 0.04 });
	assert.ok(!("pressureAdvance" in plain), "pressureAdvance is flagged obsolete in 3.7 (Move.cpp:307)");
	// Fetched by its own key, as the connector re-fetches a long array.
	assert.ok(!("pressureAdvance" in rr(m, "move.extruders", NOT_OBSOLETE)[0]));

	const real = rr(machineAt("3.7.1", loadCaptureFile(CAPTURE_371)), "move", FULL).extruders[0];
	assert.deepEqual(real.pressAdv, { d: null, k0: 0, k1: 0 });
});

test("3.6.3: extruders report pressureAdvance with or without `o`, and no pressAdv", () => {
	const m = machineAt("3.6.3");
	for (const flags of [FULL, NOT_OBSOLETE]) {
		const extruder = rr(m, "move", flags).extruders[0];
		assert.equal(extruder.pressureAdvance, 0.04);
		assert.ok(!("pressAdv" in extruder));
	}
});

// --- scope 3: boards[0] verbose-only fields ----------------------------------

/**
 * Every entry of the boards[0] table flagged ObjectModelEntryFlags::verbose in
 * RRF 3.7.1 src/Platform/Platform.cpp:220-253 — the changelog's "now only
 * reported in verbose mode" list names six of them and leaves out `maxMotors`
 * (:231) and `supportsDirectDisplay` (:242).
 */
const VERBOSE_ONLY = [
	"firmwareDate", "firmwareFileName", "iapFileNameSBC", "iapFileNameSD",
	"maxMotors", "supportsDirectDisplay", "uniqueId", "wifiFirmwareFileName",
];
/** The same table's entries that are NOT flagged verbose (none / liveNotPanelDue). */
const ALWAYS_REPORTED = [
	"canAddress", "directDisplay", "drivers", "firmwareName", "firmwareVersion",
	"freeRam", "mcuTemp", "name", "shortName", "v12", "vIn",
];

test("3.7.1: boards[0] identity fields need the `v` flag; expansion boards do not", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371));
	const verbose = rr(m, "boards", FULL);
	for (const field of VERBOSE_ONLY) assert.ok(field in verbose[0], `${field} missing WITH v`);
	const terse = rr(m, "boards", NOT_VERBOSE);
	for (const field of VERBOSE_ONLY) assert.ok(!(field in terse[0]), `${field} reported WITHOUT v`);
	assert.equal(terse[0].firmwareVersion, "3.7.1");
	// "Expansion boards still report them in non-verbose mode."
	assert.ok("firmwareDate" in terse[1]);
	assert.ok("uniqueId" in terse[1]);
	// The synthetic board too.
	const base = machineAt("3.7.1");
	assert.ok(!("uniqueId" in rr(base, "boards", NOT_VERBOSE)[0]));
	assert.equal(rr(base, "boards", FULL)[0].uniqueId, "MOCK00-000000-000000-MOCKID");
});

test("3.7.1: boards[0] without `v` is exactly the fields the firmware does not flag verbose", () => {
	// The real board's own key set, so a verbose field nobody listed still shows
	// up here: without `v` nothing but the unflagged entries may be served.
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371));
	assert.deepEqual(Object.keys(rr(m, "boards", NOT_VERBOSE)[0]).sort(), [...ALWAYS_REPORTED].sort());
	// Positive control: with `v` the same board reports the verbose ones too.
	assert.deepEqual(Object.keys(rr(m, "boards", FULL)[0]).sort(), [...ALWAYS_REPORTED, ...VERBOSE_ONLY].sort());
});

test("3.7.1: boards[0] reached by an index STEP (key=boards.0) is hidden like key=boards", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371));
	assert.deepEqual(Object.keys(rr(m, "boards.0", NOT_VERBOSE)).sort(), [...ALWAYS_REPORTED].sort());
	// Positive control: with `v` the same key reports the verbose ones too.
	assert.deepEqual(Object.keys(rr(m, "boards.0", FULL)).sort(), [...ALWAYS_REPORTED, ...VERBOSE_ONLY].sort());
	for (const field of VERBOSE_ONLY) {
		assert.equal(rr(m, `boards.0.${field}`, NOT_VERBOSE), null, `${field} reported WITHOUT v by its own key`);
		assert.notEqual(rr(m, `boards.0.${field}`, FULL), null, `${field} missing WITH v by its own key`);
	}
	assert.equal(rr(m, "boards.0.maxHeaters", FULL), null);
	// Board 1 is an expansion board and keeps them; 3.6.3 hides nothing.
	assert.ok("uniqueId" in rr(m, "boards.1", NOT_VERBOSE));
	assert.ok("uniqueId" in rr(machineAt("3.6.3", loadCaptureFile(CAPTURE_363)), "boards.0", NOT_VERBOSE));
	// The obsolete rule's "every index" step, reached the same way.
	assert.equal(rr(machineAt("3.7.1"), "move.extruders.0.pressureAdvance", NOT_OBSOLETE), null);
	assert.equal(rr(machineAt("3.7.1"), "move.extruders.0.pressureAdvance", FULL), 0.04);
});

test("3.6.3: boards[0] identity fields are served without `v`, as before", () => {
	const terse = rr(machineAt("3.6.3", loadCaptureFile(CAPTURE_363)), "boards", NOT_VERBOSE);
	for (const field of ["firmwareDate", "firmwareFileName", "iapFileNameSD", "maxMotors", "supportsDirectDisplay", "uniqueId"]) {
		assert.ok(field in terse[0], `${field} missing in 3.6.3 mode`);
	}
});

test("the rr view filters BEFORE chunking, so board 0 is board 0 in every chunk", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371));
	const first = buildModelResponse(m, "boards", "d99no", 2);
	assert.equal(first.next, 2);
	assert.ok(!("uniqueId" in (first.result as Om[])[0]!));
	// Index 0 of the SECOND chunk is board 2, an expansion board: it keeps it.
	const second = buildModelResponse(m, "boards", "d99noa2", 2);
	assert.ok("uniqueId" in (second.result as Om[])[0]!);
});

test("the DSF surface serves the DSF-shaped model, which keeps what DSF keeps", async t => {
	const mock = await startMock({ firmware: "3.7.1", model: loadCaptureFile(CAPTURE_371), dsf: true, requireAuth: false });
	t.after(() => mock.close());
	const model = await mock.getJson("machine/model");
	// Read off the real DSF 3.7.1 capture: DSF keeps its own model.
	assert.ok("maxHeaters" in model.boards[0]);
	assert.ok("uniqueId" in model.boards[0]);
	assert.ok(Array.isArray(model.heat.bedHeaters));
	assert.deepEqual(model.heat.bedHeaterMapping, [[0]]);
	assert.equal(model.move.kinematics.name, "coreXY");
});

// --- scope 6: the capture loader works at both versions ----------------------

test("both bundled captures serve over HTTP with synthesized seqs and no SBC keys", async t => {
	const cases: Array<[FirmwareVersion, URL]> = [["3.6.3", CAPTURE_363], ["3.7.1", CAPTURE_371]];
	for (const [firmware, capture] of cases) {
		const mock = await startMock({ firmware, model: loadCaptureFile(capture) });
		t.after(() => mock.close());
		const key = await mock.connect();
		const seqs = (await mock.getJson("rr_model?key=seqs", key)).result;
		for (const polled of ["boards", "heat", "move", "sensors", "state", "tools"]) {
			assert.equal(typeof seqs[polled], "number", `${firmware}: seqs.${polled}`);
		}
		const root = (await mock.getJson("rr_model?key=&flags=d1", key)).result;
		assert.ok(!("sbc" in root) && !("plugins" in root), `${firmware}: SBC-only keys served`);
		const boards = await fetchStitched(mock, key, "boards", "d99vno");
		assert.equal(boards.length, 6);
		assert.equal(boards[0].firmwareVersion, firmware);
		const axes = await fetchStitched(mock, key, "move.axes", "d99vno");
		assert.equal(axes.map((a: Om) => a.letter).join(""), "XYZUVWC");
	}
});

// --- scope 4: M955 / M956 ----------------------------------------------------

test("3.7.1: M955 takes an accelerometer NUMBER and rejects the board address form", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	// GetLimitedUIValue('P', 10) reads 20 and throws (GCodeBuffer.cpp:654).
	assert.equal(m.execute("M955 P20.0"), "Error: M955: parameter 'P' too high");
	assert.equal(m.execute("M955 P20.0 I10"), "Error: M955: parameter 'P' too high");
	assert.equal(m.om.sensors.accelerometers[0].orientation, 41, "a rejected M955 changed the model");
	// MustSee('P') (GCodeBuffer.cpp:539).
	assert.equal(m.execute("M955"), "Error: M955: missing parameter 'P'");
	assert.equal(m.execute('M955 C"20.i2c.lis"'), "Error: M955: missing parameter 'P'");
	// The tool board's own report (AccelerometerHandler.cpp:389).
	assert.equal(
		m.execute("M955 P0"),
		"Accelerometer 0 on board 20 type LIS3DH with orientation 41 samples at 1344Hz with 10-bit resolution",
	);
	assert.equal(
		m.execute("M955 P3"),
		"Accelerometer 3 on board 23 type LIS3DH with orientation 41 samples at 1344Hz with 10-bit resolution",
	);
	// An unused number is a message, not an error (Accelerometers.cpp:524).
	assert.equal(m.execute("M955 P7"), "Accelerometer 7 is not configured");
});

test("3.7.1: M955 applies I/S/R only together with C, and reports them in sensors", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	const sensorsSeq = m.seqs["sensors"]!;
	const boardsSeq = m.seqs["boards"]!;
	// Without C the command only reports.
	assert.match(m.execute("M955 P0 I10 S400 R8"), /^Accelerometer 0 on board 20 .* orientation 41 samples at 1344Hz with 10-bit/);
	assert.equal(m.om.sensors.accelerometers[0].orientation, 41);

	assert.equal(m.execute('M955 P0 C"20.i2c.lis" I10 S400 R8'), "");
	assert.deepEqual(m.om.sensors.accelerometers[0], {
		orientation: 10, points: 0, port: "20.i2c.lis", resolution: 8, runs: 0, samplingRate: 400,
	});
	assert.ok(m.seqs["sensors"]! > sensorsSeq, "the sensors key is updated when an accelerometer is configured");
	assert.equal(m.seqs["boards"], boardsSeq, "3.7 no longer reports accelerometers under boards");
	assert.equal(
		m.execute("M955 P0"),
		"Accelerometer 0 on board 20 type LIS3DH with orientation 10 samples at 400Hz with 8-bit resolution",
	);
});

test("3.7.1: a no-C M955 answered by a remote board updates the sensors key", () => {
	// Accelerometers.cpp:526-537: the line goes to the board, and on success the
	// main board stores the reply's rate and resolution and calls SensorsUpdated()
	// — a bare report included.
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	let seq = m.seqs["sensors"]!;
	const boardsSeq = m.seqs["boards"]!;
	for (const line of ["M955 P0", "M955 P3", "M955 P0 I10 S400 R8"]) {
		assert.match(m.execute(line), /^Accelerometer \d on board 2\d /);
		assert.ok(m.seqs["sensors"]! > seq, `${line} did not update sensors`);
		seq = m.seqs["sensors"]!;
	}
	assert.equal(m.seqs["boards"], boardsSeq);
	// Nothing went to a board: an unused number, and a refused line.
	m.execute("M955 P7");
	m.execute("M955 P20.0");
	assert.equal(m.seqs["sensors"], seq);
	// A LOCAL accelerometer only reports (Accelerometers.cpp:541-550).
	const local = machineAt("3.7.1", undefined, "shaping");
	assert.match(local.execute("M955 P0"), /^Accelerometer 0 is on board 0 /);
	const localSeq = local.seqs["sensors"]!;
	local.execute("M955 P0");
	assert.equal(local.seqs["sensors"], localSeq);
});

test("3.6.3: an M955 report updates no key, as before", () => {
	const m = machineAt("3.6.3", loadCaptureFile(CAPTURE_363), "shaping");
	const seqs = { ...m.seqs };
	assert.match(m.execute("M955 P20.0"), /^Accelerometer 20:0 /);
	assert.deepEqual({ ...m.seqs }, seqs);
});

test("3.7.1: one accelerometer per board, and C\"nil\" removes one", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	// Accelerometers.cpp:408.
	assert.equal(
		m.execute('M955 P5 C"20.i2c.lis"'),
		"Error: M955: accelerometer on board 20 is already in use as accelerometer 0",
	);
	assert.equal(m.execute('M955 P0 C"nil"'), "");
	assert.equal(m.om.sensors.accelerometers[0], null);
	assert.equal(m.execute("M955 P0"), "Accelerometer 0 is not configured");
	// Accelerometers.cpp:579.
	assert.equal(m.execute("M956 P0 S1000 A2"), "Error: M956: accelerometer 0 not configured");
	// Board 20 is free again, under any number.
	assert.equal(m.execute('M955 P5 C"20.i2c.lis" I41'), "");
	assert.equal(m.om.sensors.accelerometers[5].port, "20.i2c.lis");
	assert.equal(m.om.sensors.accelerometers[4], null, "unused numbers below a used one are null slots");
});

test("3.7.1: M956 takes the accelerometer number, and the run lands in sensors", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	assert.equal(m.execute("M956 P20.0 S1000 A2"), "Error: M956: parameter 'P' too high");
	assert.equal(m.execute("M956 S1000 A2"), "Error: M956: missing parameter 'P'");
	assert.equal(m.execute("M956 P0 A2"), "Error: M956: missing parameter 'S'");
	assert.equal(m.execute("M956 P0 S1000"), "Error: M956: missing parameter 'A'");

	assert.equal(m.execute('M956 P1 S1000 A2 F"run.csv"'), "");
	const sensorsSeq = m.seqs["sensors"]!;
	m.execute("G1 X80 F6000");
	m.advance(5_000);
	const csv = new TextDecoder().decode(m.sd.read("0:/sys/accelerometer/run.csv")!);
	assert.equal(csv.split("\n")[0], "Sample,X,Y,Z");
	assert.ok(csv.split("\n").length > 1000);
	assert.equal(m.om.sensors.accelerometers[1].runs, 1);
	assert.equal(m.om.sensors.accelerometers[1].points, 1000);
	assert.equal(m.om.sensors.accelerometers[0].runs, 0, "the run landed on the wrong accelerometer");
	assert.ok(m.seqs["sensors"]! > sensorsSeq, "the sensors key is updated when a run completes");
});

test("3.7.1: M956 with no F names the file by board and clock", () => {
	const m = machineAt("3.7.1", loadCaptureFile(CAPTURE_371), "shaping");
	m.advance(1_000);
	const stamp = String(m.om.state.time); // e.g. 2026-07-12T12:00:01
	assert.equal(m.execute("M956 P2 S500 A2"), "");
	m.execute("G1 X80 F6000");
	// Accelerometers.cpp:612 — "<board>_YYYY-MM-DD_HH.MM.SS.csv".
	const expected = `22_${stamp.slice(0, 10)}_${stamp.slice(11).replaceAll(":", ".")}.csv`;
	const listing = m.sd.list("0:/sys/accelerometer");
	assert.ok(Array.isArray(listing), `0:/sys/accelerometer is ${String(listing)}`);
	assert.deepEqual(listing.map(e => e.name), [expected]);
});

test("3.6.3: M955 / M956 keep the board-address form they had", () => {
	const m = machineAt("3.6.3", loadCaptureFile(CAPTURE_363), "shaping");
	assert.equal(
		m.execute("M955 P20.0"),
		"Accelerometer 20:0 type LIS3DH with orientation 41 samples at 1344Hz with 10-bit resolution",
	);
	assert.equal(m.execute("M955 P20.0 I10"), "");
	assert.equal(m.om.boards.find((b: Om) => b.canAddress === 20).accelerometer.orientation, 10);
	assert.equal(m.execute("M955"), "Error: M955: missing or malformed P parameter");
	assert.equal(m.execute('M956 P20.0 S1000 A2 F"run.csv"'), "");
	const boardsSeq = m.seqs["boards"]!;
	m.execute("G1 X80 F6000");
	m.advance(5_000);
	assert.equal(m.om.boards.find((b: Om) => b.canAddress === 20).accelerometer.runs, 1);
	assert.ok(m.seqs["boards"]! > boardsSeq);
	assert.ok(!("accelerometers" in m.om.sensors));
});
