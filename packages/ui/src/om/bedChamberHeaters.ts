/**
 * Which heaters are the bed's and the chamber's.
 *
 * The two pinned firmware lines keep this in different places. 3.6 has
 * `heat.bedHeaters` / `heat.chamberHeaters`: one heater number per slot, -1 for
 * an empty slot (reference/objectmodel/src/heat/index.ts:6). 3.7 has
 * `heat.bedHeaterMapping` / `heat.chamberHeaterMapping`: a list of heater
 * numbers per slot, because one bed can now run several heaters
 * (reference/3.7/objectmodel/src/heat/index.ts:10). On 3.7 the flat arrays are
 * obsolete: rr_model serves them only with the `o` flag, and the DSF model
 * still carries them beside the mapping.
 *
 * IN om/ AND NOT IN A CARD: three cards and the chart series ask this, and it
 * is a question about the board.
 */
import { type FirmwareLine, firmwareLineOf, reportedFirmware } from "./firmware.ts";
import type { ObjectModel } from "./types.ts";

/** Not exported, so no other module can name the key — and therefore none can
 *  write an object literal that is a `BedChamberHeaters`. */
declare const resolved: unique symbol;
type Resolved = { readonly [resolved]: true };

/** One heater in one bed or chamber slot. A slot with several heaters (3.7)
 *  appears once per heater, with the same `slot`. */
export interface MappedHeater {
	/** The bed or chamber slot: the P of M140 / M141. */
	readonly slot: number;
	/** Index into `heat.heaters`. */
	readonly heater: number;
}

/** The firmware line is one of the two pinned ones, and this is what it says. */
export type KnownBedChamberHeaters = Resolved & {
	readonly known: true;
	readonly line: FirmwareLine;
	readonly beds: readonly MappedHeater[];
	readonly chambers: readonly MappedHeater[];
};

/** The firmware line is not known, so neither list exists to be read. */
export type UnknownBedChamberHeaters = Resolved & {
	readonly known: false;
	/** false = no main board in the model yet (not connected, or mid-sync). */
	readonly boardReported: boolean;
	/** The version text the main board gave, "" when it gave none. */
	readonly reported: string;
};

export type BedChamberHeaters = KnownBedChamberHeaters | UnknownBedChamberHeaters;

/** The two places the brand is applied. Private: a value of either type can
 *  only come out of bedChamberHeatersOf. */
const knownHeaters = (v: Omit<KnownBedChamberHeaters, typeof resolved>): KnownBedChamberHeaters =>
	v as unknown as KnownBedChamberHeaters;
const unknownHeaters = (v: Omit<UnknownBedChamberHeaters, typeof resolved>): UnknownBedChamberHeaters =>
	v as unknown as UnknownBedChamberHeaters;

/** A heater number as the object model means one: an index, so a whole number
 *  that is not negative. -1 is RRF's "no heater". */
const isHeaterNumber = (v: unknown): v is number =>
	typeof v === "number" && Number.isInteger(v) && v >= 0;

/** 3.6 shape: `flat[slot]` is the slot's heater, or -1. */
function fromFlat(flat: unknown): MappedHeater[] {
	if (!Array.isArray(flat)) return [];
	const out: MappedHeater[] = [];
	// Index loop, not forEach: on a Solid store proxy a plain indexed read is
	// what is tracked.
	for (let slot = 0; slot < flat.length; slot++) {
		const heater: unknown = flat[slot];
		if (isHeaterNumber(heater)) out.push({ slot, heater });
	}
	return out;
}

/** 3.7 shape: `mapping[slot]` is the list of the slot's heaters. */
function fromMapping(mapping: unknown): MappedHeater[] {
	if (!Array.isArray(mapping)) return [];
	const out: MappedHeater[] = [];
	for (let slot = 0; slot < mapping.length; slot++) {
		const heaters: unknown = mapping[slot];
		if (!Array.isArray(heaters)) continue;
		for (let i = 0; i < heaters.length; i++) {
			const heater: unknown = heaters[i];
			if (isHeaterNumber(heater)) out.push({ slot, heater });
		}
	}
	return out;
}

/**
 * The bed and chamber heaters of the connected board, read the way its
 * firmware line stores them.
 *
 * @invariant bed-and-chamber-heaters-follow-the-firmware-line
 * @rung 7  sole-constructor type — the result carries a brand whose key this
 *          module does not export, so this function is the only way to hold a
 *          value of the type, and heaterSeries and bedControlRows accept
 *          nothing else. The four field names are also absent from the `Heat`
 *          type, so a card that reads one off `heat` itself does not compile.
 *          The line comes from firmwareLineOf and the switch has no default
 *          arm that names a line; an unknown line produces a value with no
 *          `beds` or `chambers` property at all
 * @why 3.7 serves the flat arrays only on request, and over DSF serves them
 *      beside the mapping. Reading whichever is present would show no bed on a
 *      3.7 board over rr_model, and would let a stale flat array outvote the
 *      mapping over DSF — for a multi-heater bed, showing one heater of several
 */
export function bedChamberHeatersOf(om: Pick<ObjectModel, "boards" | "heat">): BedChamberHeaters {
	const line: FirmwareLine | null = firmwareLineOf(om);
	// Open read: the live-patch route reaches the store without the shape gate
	// (om-entry-shape-gate), so nothing about these four is assumed.
	const heat = om.heat as unknown as Record<string, unknown>;
	switch (line) {
		case null:
			return unknownHeaters({
				known: false,
				boardReported: (om.boards[0] ?? null) !== null,
				reported: reportedFirmware(om),
			});
		case "3.6":
			return knownHeaters({
				known: true, line,
				beds: fromFlat(heat.bedHeaters),
				chambers: fromFlat(heat.chamberHeaters),
			});
		case "3.7":
			return knownHeaters({
				known: true, line,
				beds: fromMapping(heat.bedHeaterMapping),
				chambers: fromMapping(heat.chamberHeaterMapping),
			});
		default: {
			const unhandled: never = line;
			throw new Error(`unhandled firmware line: ${String(unhandled)}`);
		}
	}
}

/**
 * The bed rows of the Tools & heaters card: which heater each row reads, and
 * which bed slot its M140 addresses.
 *
 * 3.7: one row per heater of every bed slot, so a bed on several heaters shows
 * each reading. Rows of one slot share the slot's setpoint, because M140 sets
 * a slot and "all heaters in a slot are controlled together"
 * (reference/3.7/duet-gcode.md, M140 notes).
 *
 * 3.6: ONE row — the first bed heater — addressed as bed 0. That is what the
 * card did before GIT_240 and it is kept exactly (Gabe, 2026-12-08: 3.6.3
 * behaviour does not change). On a 3.6 machine whose only bed is not in slot 0
 * the row therefore still sends `M140 P0`; whether to widen 3.6 to the 3.7
 * form is an open question reported on GIT_240, not decided here.
 */
export function bedControlRows(resolvedHeaters: BedChamberHeaters): readonly MappedHeater[] {
	if (!resolvedHeaters.known) return [];
	switch (resolvedHeaters.line) {
		case "3.6": {
			const first = resolvedHeaters.beds[0];
			return first === undefined ? [] : [{ slot: 0, heater: first.heater }];
		}
		case "3.7":
			return resolvedHeaters.beds;
		default: {
			const unhandled: never = resolvedHeaters.line;
			throw new Error(`unhandled firmware line: ${String(unhandled)}`);
		}
	}
}

/** What a bed slot is called. Slot 0 is "Bed", as it always was; a further
 *  slot carries its number so two rows cannot both read "Bed". */
export function bedName(slot: number): string {
	return slot === 0 ? "Bed" : `Bed ${slot}`;
}

/**
 * The sentence a card shows when the bed and chamber heaters cannot be told
 * apart from the rest, or null when there is nothing to say.
 *
 * Null before any board has reported: that is the ordinary state of a page
 * that has not connected yet, and the cards already show it as "Waiting".
 */
export function bedChamberNotice(resolvedHeaters: BedChamberHeaters): string | null {
	if (resolvedHeaters.known || !resolvedHeaters.boardReported) return null;
	const said = resolvedHeaters.reported === ""
		? "the board reported no firmware version"
		: `firmware ${resolvedHeaters.reported} is not 3.6 or 3.7`;
	return `Bed and chamber heaters not identified: ${said}`;
}
