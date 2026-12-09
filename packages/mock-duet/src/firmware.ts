/**
 * Which firmware line the mock is, and everything that follows from it.
 *
 * dwc-ng supports RRF 3.6.3 and RRF 3.7.1 at once (Gabe, 2026-12-08), so the
 * mock has to be able to be either. Three things differ between the two, and
 * all three are decided here, from one value:
 *
 *  1. the SHAPE of the stored model (`shapeModel`) — where accelerometers,
 *     bed heaters, pressure advance and per-motion-system values live;
 *  2. what a standalone `rr_model` reply shows of it (`rrView`) — 3.7 firmware
 *     hides obsolete fields without the `o` flag and some `boards[0]` fields
 *     without `v`, and no longer has `boards[0].maxHeaters` at all;
 *  3. the M955/M956 dialect (accelerometer.ts switches on the same value).
 *
 * Two authorities, and they are NOT interchangeable. The stored model is
 * DSF-shaped — it is what `GET /machine/model` returns, and the bundled
 * captures are exactly that — so its 3.7 shape follows the real 3.7.1 capture
 * (captures/om-snapshot-3.7.1-2026-12-08.json) and reference/3.7/objectmodel.
 * DSF keeps its own model: the capture still carries `boards[0].maxHeaters`
 * and `heat.bedHeaters`. What the FIRMWARE reports over `rr_model` follows the
 * RRF changelog ("Object model changes since 3.6.3", 3.7.0 and 3.7.1) and the
 * object-model tables in the RRF source at tag 3.7.1; that difference is the
 * whole job of `rrView`.
 *
 * @invariant firmware-is-one-closed-value
 * @rung 7  sole-constructor type — `FirmwareVersion` is a union of exactly the
 *          two pinned lines, `parseFirmwareVersion` is the only function that
 *          turns text into one, and every place behaviour differs is an
 *          exhaustive `switch` ending in `unknownFirmware(x: never)`. A branch
 *          for a version outside the union does not compile, and a third line
 *          added to the union stops compilation at every switch until each
 *          says what that line does. `Machine.firmware` is `readonly`, so a
 *          machine cannot change line under a model shaped for the other
 * @why a mock that served a 3.7 model while parsing 3.6 G-code (or the
 *      reverse) would be a board that does not exist; UAT against it proves
 *      nothing about either real one, and a UI fix "verified" there ships
 *      broken to both
 */

import type { Om } from "./snapshot.ts";

export const FIRMWARE_VERSIONS = ["3.6.3", "3.7.1"] as const;
export type FirmwareVersion = (typeof FIRMWARE_VERSIONS)[number];

/** What a machine is when nobody says: the line the mock has always been. */
export const DEFAULT_FIRMWARE: FirmwareVersion = "3.6.3";

/** Text (a CLI flag) to a firmware line; anything else is refused by name. */
export function parseFirmwareVersion(text: string): FirmwareVersion {
	const found = FIRMWARE_VERSIONS.find(v => v === text);
	if (found === undefined) {
		throw new Error(`Unknown firmware "${text}": the mock is one of ${FIRMWARE_VERSIONS.join(", ")}`);
	}
	return found;
}

/** The `default:` arm of every firmware switch. Reaching it is a compile error. */
export function unknownFirmware(firmware: never): never {
	throw new Error(`unhandled firmware line: ${String(firmware)}`);
}

// --- the stored model's shape ------------------------------------------------

/**
 * Make a model the shape its firmware line stores, in place.
 *
 * @invariant model-shape-follows-firmware
 * @rung 6  choke-point — the Machine constructor is the only way a model
 *          becomes a machine's pristine model (the base model, a capture and a
 *          caller-supplied one all arrive there), and it passes every one
 *          through this function with its own `firmware`. Every surface then
 *          serves clones of that pristine model, so no route hands out a model
 *          that skipped the shaping. 3.6.3 with a 3.6-shaped model is the
 *          identity; 3.7.1 CONVERTS a 3.6-shaped model and leaves a 3.7-shaped
 *          one as captured; 3.6.3 handed a 3.7-shaped model throws, because
 *          going backwards would mean making up 3.6 fields the capture does
 *          not hold
 * @why the bundled 3.6.3 capture, the synthetic board and every test fixture
 *      are 3.6-shaped. Without one conversion each of them would need a
 *      hand-written 3.7 twin, and the twins would drift from the originals
 *      the first time either was edited
 * @debt promotion to 7 is a `ShapedModel<F>` type only this function returns,
 *       with `Machine` storing nothing else. It needs `Om` to stop being
 *       `Record<string, any>`, which snapshot.ts keeps open on purpose so a
 *       capture can be replayed verbatim.
 */
export function shapeModel(model: Om, firmware: FirmwareVersion): Om {
	switch (firmware) {
		case "3.6.3":
			if (has37Shape(model)) {
				throw new Error(
					"This object model is 3.7-shaped (it has sensors.accelerometers, heat.bedHeaterMapping or " +
					"move.motionSystems) and cannot be served as 3.6.3. Start the mock with --firmware 3.7.1.",
				);
			}
			return model;
		case "3.7.1":
			return to37(model);
		default:
			return unknownFirmware(firmware);
	}
}

function has37Shape(model: Om): boolean {
	return Array.isArray(model.sensors?.accelerometers)
		|| Array.isArray(model.heat?.bedHeaterMapping)
		|| Array.isArray(model.move?.motionSystems);
}

function to37(model: Om): Om {
	const boards = ((model.boards ?? []) as Array<Om | null>).filter((b): b is Om => b !== null);

	// Accelerometers move from their board to sensors.accelerometers[], one per
	// M955 P number, in board order. A tool board's built-in one is on the port
	// "<canAddress>.i2c.lis" — which is what the real machine reports for the
	// same four boards after its upgrade.
	const sensors = (model.sensors ??= {}) as Om;
	if (!Array.isArray(sensors.accelerometers)) {
		const mainAddress = boards[0]?.canAddress ?? 0;
		sensors.accelerometers = boards
			.filter(b => b.accelerometer != null)
			.map(b => newAccelerometer(
				b.canAddress === mainAddress ? MAINBOARD_ACCELEROMETER_PORT : `${b.canAddress}.i2c.lis`,
				b.accelerometer,
			));
	}
	for (const board of boards) {
		delete board.accelerometer;
		board.firmwareVersion = "3.7.1";
	}

	const heat = model.heat as Om | undefined;
	if (heat !== undefined) {
		if (!Array.isArray(heat.bedHeaterMapping)) heat.bedHeaterMapping = slotMapping(heat.bedHeaters);
		if (!Array.isArray(heat.chamberHeaterMapping)) heat.chamberHeaterMapping = slotMapping(heat.chamberHeaters);
	}

	for (const fan of (model.fans ?? []) as Array<Om | null>) {
		if (fan?.thermostatic != null) delete fan.thermostatic.heaters;
	}

	const move = model.move as Om | undefined;
	if (move !== undefined) {
		for (const extruder of (move.extruders ?? []) as Array<Om | null>) {
			if (extruder === null || extruder.pressAdv != null) continue;
			// Single-slope pressure advance, the only kind 3.6 had: one constant,
			// and a threshold distance the firmware reports as null.
			const k = typeof extruder.pressureAdvance === "number" ? extruder.pressureAdvance : 0;
			extruder.pressAdv = { d: null, k0: k, k1: k };
		}
		if (!Array.isArray(move.motionSystems)) move.motionSystems = [newMotionSystem()];
	}
	return model;
}

/** The pins of the Duet documentation's own mainboard example for M955. */
export const MAINBOARD_ACCELEROMETER_PORT = "spi.cs1+spi.cs0";

/** A `sensors.accelerometers[]` entry; `from` carries a 3.6 board's counters over. */
export function newAccelerometer(port: string, from?: Om): Om {
	return {
		orientation: from?.orientation ?? 20,
		points: from?.points ?? 0,
		port,
		// What an LIS3DH on a tool board settles on, as the real board reports it.
		resolution: 10,
		runs: from?.runs ?? 0,
		samplingRate: 1344,
	};
}

/**
 * 3.6 reported one heater per bed/chamber slot, -1 for an empty one. 3.7
 * reports the heaters of each slot, and stops at the last slot in use.
 */
function slotMapping(first: unknown): number[][] {
	const slots = (Array.isArray(first) ? first : []).map(h => (typeof h === "number" && h >= 0 ? [h] : []));
	while (slots.length > 0 && slots[slots.length - 1]!.length === 0) slots.pop();
	return slots;
}

/** The parts of a motion system nothing else in the model already holds. */
function newMotionSystem(): Om {
	return {
		currentMove: { distance: 0, duration: 0, filePosition: null },
		currentObject: null,
		rotation: { angle: 0, centre: [0, 0] },
		virtualEPos: 0,
	};
}

/**
 * The heaters that are beds, wherever this firmware line records them.
 *
 * 3.6.3 hands back `heat.bedHeaters` ITSELF — one entry per bed slot, -1 for
 * an empty one, nothing filtered and nothing defaulted — because that is the
 * array the handlers read directly before the mock had a second firmware line,
 * and 3.6.3 mode behaves as it did then: M190 addresses slot 0 whether or not
 * a heater is in it. 3.7.1 has no slots to keep, only the heaters in use.
 */
export function bedHeaterNumbers(om: Om, firmware: FirmwareVersion): number[] {
	switch (firmware) {
		case "3.6.3":
			return om.heat.bedHeaters as number[];
		case "3.7.1":
			return ((om.heat?.bedHeaterMapping ?? []) as number[][]).flat();
		default:
			return unknownFirmware(firmware);
	}
}

// --- move.motionSystems[0] is a view of the fields it repeats ----------------

/**
 * 3.7 reports most per-motion-system values twice: once where 3.6 had them
 * (`state.currentTool`, `move.speedFactor`, `move.axes[].userPosition`, ...)
 * and once under `move.motionSystems[]`. The old homes stay the stored fact.
 *
 * @invariant motion-system-mirrors-are-read-not-stored
 * @rung 6  choke-point — `bindMotionSystems` replaces every repeated field of
 *          `move.motionSystems[0]` with a getter over its old home and gives
 *          it no setter, so there is no second number to fall out of step and
 *          a write to the mirror throws instead of storing one. Its sole
 *          caller is the `om` setter on Machine, the only way a model becomes
 *          the served model, so the fresh clone a reset makes is bound like
 *          the first. Only element 0 is bound: no board the mock models has a
 *          second motion system
 * @why every G-code handler that selects a tool, changes the speed factor or
 *      moves an axis writes the 3.6 home. A stored copy under motionSystems
 *      would need each of them to write twice, and the first one that forgot
 *      would have the mock telling a 3.7 client two different current tools
 * @debt promotion to 7 needs a typed model (see user-position-is-machine-plus-
 *       tool-offset in axisPosition.ts, which has the same shape and the same
 *       limit): `Om` is `Record<string, any>`, so nothing at compile time
 *       stops a handler replacing `move.motionSystems` with unbound objects.
 */
export function bindMotionSystems(om: Om, firmware: FirmwareVersion): void {
	switch (firmware) {
		case "3.6.3":
			return;
		case "3.7.1": {
			const system = om.move?.motionSystems?.[0] as Om | undefined;
			if (system == null) return;
			const mirror = (target: Om, name: string, read: () => unknown): void => {
				Object.defineProperty(target, name, { enumerable: true, configurable: true, get: read });
			};
			for (const name of ["currentTool", "nextTool", "previousTool", "restorePoints"]) {
				mirror(system, name, () => om.state?.[name] ?? (name === "restorePoints" ? [] : -1));
			}
			for (const name of ["printingAcceleration", "speedFactor", "travelAcceleration", "workplaceNumber"]) {
				mirror(system, name, () => om.move[name]);
			}
			mirror(system, "userPosition", () => ((om.move.axes ?? []) as Om[]).map(axis => axis.userPosition));
			const currentMove = (system.currentMove ??= {}) as Om;
			for (const name of ["acceleration", "deceleration", "extrusionRate", "requestedSpeed", "topSpeed"]) {
				mirror(currentMove, name, () => om.move.currentMove?.[name] ?? 0);
			}
			return;
		}
		default:
			return unknownFirmware(firmware);
	}
}

// --- what rr_model shows -----------------------------------------------------

/** The M409 flags that decide whether a field is reported at all. */
export interface ViewFlags {
	readonly verbose: boolean;
	readonly obsolete: boolean;
}

/** A path into the model; `null` matches every index of an array. */
type Step = string | number | null;
type Hidden = { readonly path: readonly Step[]; readonly unless: "v" | "o" | "never" };

/**
 * What RRF 3.7.1 leaves out of an object-model reply. Sources, in the RRF
 * source at tag 3.7.1 unless stated:
 *  - `boards[0].maxHeaters` — removed in 3.7.1 (changelog); the DSF model
 *    still has the key, which is why it is hidden here and not deleted
 *  - `boards[0]` verbose fields — every entry flagged
 *    ObjectModelEntryFlags::verbose in the boards[0] table,
 *    src/Platform/Platform.cpp:220-253 (the changelog lists six and omits
 *    `maxMotors` and `supportsDirectDisplay`); the changelog adds that
 *    expansion boards still report them without `v`
 *  - `heat.bedHeaters` / `chamberHeaters` — src/Heating/Heat.cpp:141,143
 *  - `move.extruders[].pressureAdvance` — src/Movement/Move.cpp:307
 */
const HIDDEN_371: readonly Hidden[] = [
	{ path: ["boards", 0, "maxHeaters"], unless: "never" },
	{ path: ["boards", 0, "firmwareDate"], unless: "v" },
	{ path: ["boards", 0, "firmwareFileName"], unless: "v" },
	{ path: ["boards", 0, "iapFileNameSBC"], unless: "v" },
	{ path: ["boards", 0, "iapFileNameSD"], unless: "v" },
	{ path: ["boards", 0, "maxMotors"], unless: "v" },
	{ path: ["boards", 0, "supportsDirectDisplay"], unless: "v" },
	{ path: ["boards", 0, "uniqueId"], unless: "v" },
	{ path: ["boards", 0, "wifiFirmwareFileName"], unless: "v" },
	{ path: ["heat", "bedHeaters"], unless: "o" },
	{ path: ["heat", "chamberHeaters"], unless: "o" },
	{ path: ["move", "extruders", null, "pressureAdvance"], unless: "o" },
];

const KINEMATICS_NAME_PATH: readonly Step[] = ["move", "kinematics", "name"];

/**
 * 3.6 spelling (which DSF still reports — reference/3.7/objectmodel/src/move/
 * kinematics/KinematicsBase.ts:4-18) to the name 3.7 firmware reports
 * (src/Movement/Kinematics/Kinematics.h:25-39). Names 3.7 did not change, and
 * names this table has never heard of, pass through untouched.
 */
const KINEMATICS_NAME_371: Readonly<Record<string, string>> = {
	"delta": "linearDelta",
	"Rotary delta": "rotaryDelta",
	"Scara": "scara",
	"FiveBarScara": "fiveBarScara",
	"Hangprinter": "hangprinter",
	"Polar": "polar",
};

/**
 * The part of the stored model a standalone client is shown.
 *
 * @invariant rr-view-follows-firmware
 * @rung 6  choke-point — `buildModelResponse` (model-query.ts) is the only
 *          producer of an `rr_model` result, and it passes every keyed and
 *          whole-model result through this function BEFORE depth-limiting or
 *          chunking it, so a rule written against `boards[0]` means board 0 in
 *          every chunk. The rules are data (`HIDDEN_371`), matched against the
 *          absolute path, so the same field is treated the same whether it is
 *          reached through `boards`, the whole model, or its own key — and
 *          this function turns every all-digit step of the path it is handed
 *          into the number the rules are written in (`indexSteps`), so a key
 *          that walks into an array by a step (`boards.0`) is the same path as
 *          the one the walk over `boards` builds. 3.6.3
 *          returns the value itself, untouched: that mode shows what it always
 *          showed. The `f` (live) projection is built separately in
 *          model-query.ts and contains none of the fields ruled on here
 * @why the stored model is DSF-shaped and DSF keeps fields the 3.7 firmware
 *      dropped or hid. A standalone client served the stored model verbatim
 *      would see `boards[0].maxHeaters` and an unflagged `heat.bedHeaters`,
 *      and a UI that still read them would pass UAT on the mock and lose its
 *      bed heater on the real board
 * @debt promotion to 7 is a `RrResult` type only this function mints, which
 *       the HTTP layer requires in order to answer `rr_model`. It lands with
 *       the typed-model work the other mock-duet rows name.
 */
export function rrView(firmware: FirmwareVersion, path: readonly (string | number)[], value: unknown, flags: ViewFlags): unknown {
	switch (firmware) {
		case "3.6.3":
			return value;
		case "3.7.1": {
			const steps = indexSteps(path);
			return isHidden(steps, flags) ? null : view371(steps, value, flags);
		}
		default:
			return unknownFirmware(firmware);
	}
}

/**
 * A key split on dots carries an array index as text (`"boards.0"` gives
 * `"0"`); the rules, and the paths `view371` builds as it walks, carry it as a
 * number. One spelling from here on. No object in the model has an all-digit
 * key, so nothing else is caught by this.
 */
function indexSteps(path: readonly (string | number)[]): Step[] {
	return path.map(step => (typeof step === "string" && /^\d+$/.test(step) ? Number(step) : step));
}

function matches(rule: readonly Step[], path: readonly Step[]): boolean {
	return rule.length === path.length
		&& rule.every((step, i) => (step === null ? typeof path[i] === "number" : step === path[i]));
}

function isHidden(path: readonly Step[], flags: ViewFlags): boolean {
	return HIDDEN_371.some(rule =>
		matches(rule.path, path)
		&& !((rule.unless === "v" && flags.verbose) || (rule.unless === "o" && flags.obsolete)));
}

function view371(path: readonly Step[], value: unknown, flags: ViewFlags): unknown {
	if (typeof value === "string" && matches(KINEMATICS_NAME_PATH, path)) {
		return KINEMATICS_NAME_371[value] ?? value;
	}
	if (value === null || typeof value !== "object") return value;
	if (Array.isArray(value)) return value.map((item, index) => view371([...path, index], item, flags));
	const out: Record<string, unknown> = {};
	for (const [key, child] of Object.entries(value)) {
		const childPath = [...path, key];
		if (!isHidden(childPath, flags)) out[key] = view371(childPath, child, flags);
	}
	return out;
}
