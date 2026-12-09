/**
 * Which accelerometer a tool's stored setting means ON THIS MACHINE, and is it
 * there?
 *
 * ITS OWN MODULE for the reason `resultsCodec.ts` is its own module: one file
 * was carrying two things with different lifetimes. `preconditions.ts` is 18 KB
 * of run-time gating that only the Shaping Lab needs and that is now behind the
 * lazy boundary (#126) — but the Settings › Input shaping card, which is
 * deliberately EAGER (small, on a screen the operator uses constantly), needs
 * exactly this one read to grey out a sampling control for a tool whose sensor
 * is not there. Importing the whole of `preconditions.ts` for it put the entire
 * Lab's gating on the critical path of every cold load.
 *
 * Same shape-vs-format split as `results.ts` / `resultsCodec.ts`, recorded in
 * packages/deploy/eager-budget.json: a module that is two modules.
 *
 * ONE definition, not a copy. The accel service, `preconditions.ts` and
 * `procedure.ts` all import it from here, so "the sensor `read` insisted was
 * present", "the sensor the run loop watches `runs` on" and "the sensor M955 is
 * addressed at" cannot become three different lookups.
 *
 * TWO FIRMWARE LINES (#242). The operator's setting is one string, `"20.0"` —
 * device 0 on CAN board 20 — and it stays that string on both (the config
 * format does not change). What it MEANS differs:
 *
 *  - 3.6: M955/M956 take `P20.0`, which is the stored text itself, so the
 *    address needs nothing from the object model; whether a sensor is there is
 *    a separate reading, `boards[canAddress 20].accelerometer`;
 *  - 3.7: `boards[].accelerometer` is gone. The sensor is the entry of
 *    `sensors.accelerometers[]` whose `port` is on board 20, M955/M956 take
 *    that entry's INDEX in P, and a 3.7 board answers `P20.0` with
 *    "parameter 'P' too high". One accelerometer per board, so the device
 *    half of the setting can only be 0 there.
 *
 * `resolveAccel` is where that difference lives, and the only place.
 */
import type { Accelerometer, ObjectModel } from "../om/types.ts";
import { type FirmwareLine, firmwareLineOf, reportedFirmware } from "../om/firmware.ts";

/** Not exported, so no other module can name the key — and therefore none can
 *  write an object literal that is an `AccelTarget`. */
declare const resolved: unique symbol;
type Resolved = { readonly [resolved]: true };

/** An accelerometer as 3.6 and earlier address one: device on a board. */
export type AccelTarget36 = Resolved & {
	readonly fw: "3.6";
	/** CAN address; 0 is the mainboard. */
	readonly board: number;
	readonly device: number;
};

/** An accelerometer as 3.7 and later address one: a logical number, declared
 *  on a port. */
export type AccelTarget37 = Resolved & {
	readonly fw: "3.7";
	/** The M955/M956 P number: this entry's index in `sensors.accelerometers`. */
	readonly number: number;
	/** `sensors.accelerometers[number].port`, e.g. `"20.i2c.lis"` — what M955's
	 *  C parameter has to repeat for a setting to be applied at all. */
	readonly port: string;
	/** `sensors.accelerometers[number].orientation`, which a set re-sends as I. */
	readonly orientation: number;
	/** The board that port is on; the mainboard's address when the port names none. */
	readonly board: number;
};

/**
 * One accelerometer, addressed the way the connected firmware addresses it.
 *
 * @invariant accelerometer-address-is-a-type
 * @rung 7  sole-constructor type — both arms carry a key that is a `unique
 *          symbol` this module does not export, so no other module can write a
 *          value of this type; `resolveAccel` below is the only code that
 *          makes one, and it picks the arm from the firmware line the board
 *          reports. The M955/M956 builders (control/commands.ts) take this type
 *          and nothing else, and switch on `fw`, so a 3.6 `board.device`
 *          address on a 3.7 board — or a tool number, a heater index, a
 *          hand-formatted string — is not a call that compiles
 *          (test/accel-resolve.test.ts holds the @ts-expect-error lines)
 * @why P is `board.device` on 3.6 and a logical number on 3.7, and each
 *      firmware reads the other's form as something else: 3.7.1 reads `P20.0`
 *      as 20 and refuses it as too high, and a bare index on 3.6 addresses the
 *      mainboard — on this toolchanger every accelerometer is on a CAN
 *      toolboard, so that would be a capture from the wrong sensor, which looks
 *      like a real capture and would be fitted, ranked and applied. The 3.6
 *      mainboard spelling follows reference/dwc
 *      (plugins/InputShaping/RecordMotionProfileDialog.vue:273-277), which maps
 *      canAddress 0 to "0" and everything else to `${canAddress}.0`
 */
export type AccelTarget = AccelTarget36 | AccelTarget37;

/** Why a tool's setting does not name a usable accelerometer right now. */
export type AccelUnresolved =
	/** No `accelByTool` entry for this tool at all. */
	| { readonly kind: "unmapped" }
	/** An entry that is not `board.device` with a board in the CAN range. */
	| { readonly kind: "malformed"; readonly stored: string }
	/** The main board has not reported a version this build can read, so there
	 *  is no telling which form it accepts. `reported` is what it did say. */
	| { readonly kind: "firmware-unknown"; readonly reported: string }
	/** 3.7 only: the setting names a device other than 0. That firmware has one
	 *  accelerometer per board, so there is no second device to mean; `board`
	 *  is the board the setting names, whose only address is `<board>.0`. */
	| { readonly kind: "one-per-board"; readonly stored: string; readonly board: number }
	/** 3.7 only: the machine reports no accelerometer on that board. On 3.7 the
	 *  P number IS the sensor's place in the machine's list, so without an entry
	 *  there is nothing to address. (3.6 addresses from the text alone and
	 *  reports an absent sensor as `present: false` instead.) */
	| { readonly kind: "no-sensor"; readonly addr: string };

export type AccelResolution =
	/** `present` is whether the machine reported a sensor at `accel` in the
	 *  model this was resolved from — `accelerometerOf`, asked once, here. Always
	 *  true on 3.7, where the address is made from the entry; on 3.6 it can be
	 *  false, and M955 may still be sent so the BOARD says what is there. */
	| { readonly ok: true; readonly accel: AccelTarget; readonly present: boolean }
	| { readonly ok: false; readonly why: AccelUnresolved };

/** The stored `"board.device"`, as its two numbers. 0 is the mainboard and
 *  1..126 is the CAN address range (reference/duet-gcode.md, M959). */
function parseStored(stored: string): { board: number; device: number } | null {
	const m = /^(\d+)\.(\d+)$/.exec(stored);
	if (m === null) return null;
	const board = Number(m[1]);
	const device = Number(m[2]);
	if (!Number.isInteger(board) || board > 126 || !Number.isInteger(device)) return null;
	return { board, device };
}

/** The main board's CAN address: first item of `boards`, 0 unless it says otherwise. */
const mainAddress = (om: ObjectModel): number => om.boards[0]?.canAddress ?? 0;

/** A 3.6 board's own accelerometer, or null. Matched on `canAddress`, never the
 *  array index: the index is the order the firmware happens to report boards
 *  in, and a capture addressed at the wrong board is a real-looking file from
 *  the wrong sensor. */
function boardAccelerometer(om: ObjectModel, board: number): Accelerometer | null {
	const found = om.boards.find((b) => b !== null && (b.canAddress ?? 0) === board);
	return found?.accelerometer ?? null;
}

type SensorEntry = { readonly entry: Accelerometer; readonly port: string; readonly orientation: number; readonly board: number };

/**
 * `sensors.accelerometers[index]` on a 3.7 board, read as what it has to be to
 * be addressed: an object with a text port and a whole-number orientation.
 *
 * Parse, don't trust. The key is not in the vendored 3.6 shape, the live d99fn
 * patch route never meets `conformModelKey`, and both fields end up inside a
 * command — so an entry missing either is not an accelerometer here, rather
 * than one with a default orientation a set would then WRITE to the board.
 *
 * The board is the CAN address in front of the port (`"20.i2c.lis"` is on board
 * 20); a port with no address in front (`"spi.cs1+spi.cs0"`) is on the
 * mainboard (reference/3.7/duet-gcode.md, M955: C "includes the board CAN
 * address if it is not the main board").
 */
function sensorEntry(om: ObjectModel, index: number): SensorEntry | null {
	const list: unknown = om.sensors.accelerometers;
	if (!Array.isArray(list)) return null;
	const raw: unknown = list[index];
	if (typeof raw !== "object" || raw === null) return null;
	const { port, orientation } = raw as { port?: unknown; orientation?: unknown };
	if (typeof port !== "string" || port === "") return null;
	if (typeof orientation !== "number" || !Number.isInteger(orientation) || orientation < 0) return null;
	const prefix = /^(\d+)\./.exec(port);
	return { entry: raw as Accelerometer, port, orientation, board: prefix === null ? mainAddress(om) : Number(prefix[1]) };
}

/** RRF 3.7 allows accelerometer numbers 0 to 9 (reference/3.7/duet-gcode.md, M955 P). */
const MAX_ACCELEROMETERS = 10;

/**
 * Turn a tool's stored setting into the address the connected firmware takes.
 *
 * The ONLY producer of an `AccelTarget`. It answers from three readings and
 * nothing else: the stored text, the firmware line the main board reports
 * (om/firmware.ts), and that line's own home for accelerometers. The other
 * line's home is not consulted — a leftover `boards[].accelerometer` on a 3.7
 * board must not mint a `board.device` address.
 *
 * On 3.6 the ADDRESS is the stored text and nothing else, exactly as before
 * #242: a setting that parses is addressable whether or not the model shows a
 * sensor there, and only `present` reads the model. On 3.7 the address cannot
 * be made without the sensor's entry, and the device half must be 0.
 *
 * An unresolved setting is an answer with a reason, never a best guess: every
 * caller gets `ok: false` and has no address to send anything to.
 */
export function resolveAccel(om: ObjectModel, stored: string | undefined): AccelResolution {
	if (stored === undefined) return { ok: false, why: { kind: "unmapped" } };
	const want = parseStored(stored);
	if (want === null) return { ok: false, why: { kind: "malformed", stored } };
	const line: FirmwareLine | null = firmwareLineOf(om);
	switch (line) {
		case null:
			return { ok: false, why: { kind: "firmware-unknown", reported: reportedFirmware(om) } };
		case "3.6": {
			const accel = { fw: "3.6", board: want.board, device: want.device } as AccelTarget36;
			return { ok: true, accel, present: accelerometerOf(om, accel) !== null };
		}
		case "3.7": {
			if (want.device !== 0) return { ok: false, why: { kind: "one-per-board", stored, board: want.board } };
			for (let number = 0; number < MAX_ACCELEROMETERS; number++) {
				const e = sensorEntry(om, number);
				if (e === null || e.board !== want.board) continue;
				const accel = { fw: "3.7", number, port: e.port, orientation: e.orientation, board: e.board } as AccelTarget37;
				return { ok: true, accel, present: accelerometerOf(om, accel) !== null };
			}
			return { ok: false, why: { kind: "no-sensor", addr: stored } };
		}
		default: {
			const unhandled: never = line;
			throw new Error(`unhandled firmware line: ${String(unhandled)}`);
		}
	}
}

/**
 * The live accelerometer entry behind an address — its `points` and `runs`
 * counters — or null when the machine no longer reports that sensor there.
 *
 * "No longer" is the point of asking again with an address already in hand: a
 * run holds its address for minutes, and this is how it notices the sensor went
 * away. It also refuses an address minted on the other firmware line, and a 3.7
 * number that has since been re-declared on a different port, so an address
 * that has gone stale reads as absent instead of as somebody else's sensor.
 */
export function accelerometerOf(om: ObjectModel, accel: AccelTarget): Accelerometer | null {
	if (firmwareLineOf(om) !== accel.fw) return null;
	switch (accel.fw) {
		case "3.6":
			return boardAccelerometer(om, accel.board);
		case "3.7": {
			const e = sensorEntry(om, accel.number);
			return e !== null && e.port === accel.port ? e.entry : null;
		}
		default: {
			const unhandled: never = accel;
			throw new Error(`unhandled accelerometer address: ${JSON.stringify(unhandled)}`);
		}
	}
}

/**
 * The text that goes after P in M955 and M956 for this address.
 *
 * Digits, and on 3.6 at most one dot between digits — nothing an interpolation
 * into a command could be hurt by. 3.6 spells the mainboard's own device 0 as
 * the bare `0` ("Use P0 for an accelerometer connected locally",
 * reference/duet-gcode.md, M955 notes); 3.7's P is the logical number alone.
 * Stated once, here, so the builders and the sentences that name a sensor
 * cannot spell it two ways.
 */
export function accelParamText(accel: AccelTarget): string {
	switch (accel.fw) {
		case "3.6":
			return accel.board === 0 && accel.device === 0 ? "0" : `${String(accel.board)}.${String(accel.device)}`;
		case "3.7":
			return String(accel.number);
		default: {
			const unhandled: never = accel;
			throw new Error(`unhandled accelerometer address: ${JSON.stringify(unhandled)}`);
		}
	}
}

/** A sensor's name for a sentence: its P parameter, and on 3.7 the port beside
 *  it, since a bare number says nothing about which board it is. */
export function accelLabel(accel: AccelTarget): string {
	return accel.fw === "3.7" ? `${accelParamText(accel)} (${accel.port})` : accelParamText(accel);
}
