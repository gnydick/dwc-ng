import type { Axis } from "./types.ts";

/**
 * The coordinate frames the Position card can show (#226, #228).
 *
 * USER is where the selected tool is in the coordinates a G-code is written
 * in; MACH is where the head physically is. They differ by the tool's offset.
 *
 * Everything that depends on the frame is ONE row of this table: which field
 * of the axis is read, what the chip says, what its title says, and which
 * frame a click goes to. The table is a `Record` over the union, so a third
 * frame does not compile until it has all four — the card cannot print one
 * frame under another's label, and the toggle cannot land on a frame with no
 * row.
 *
 * @invariant position-frame-is-one-row
 * @rung 7  the TYPE is the mechanism — `POSITION_FRAMES` is a
 *          `Record<PositionFrame, FrameRow>`, so a frame without a field, a
 *          chip label, a title and a next frame does not compile, and
 *          `axisReading`, the chip and the toggle all index that one table by
 *          the one frame signal. There is no second place that maps a frame to
 *          a field or to a label for the two to disagree in
 * @why #228 added a second frame to a card that #226 had just corrected for
 *      showing the wrong one. A chip reading "USER" over machine numbers is
 *      that same defect with a label vouching for it, and with the field
 *      chosen in the card body and the label chosen in the header it is one
 *      edit away
 */
// NOT covered by the invariant above, and a separate property: the table
// cannot stop the card READING a position field directly and printing it
// beside the chip. That is held at rung 4 only — a source read
// (test/position-card.test.ts) fails the suite if PositionCard.tsx names
// `userPosition` or `machinePosition`, or if either layout stops printing
// through `axisReading(axis, positionFrame())`. It is not declared as its own
// invariant because the register's below-rung-6 ceiling is full; closing it
// means a body that is handed readings instead of axes, so the fields are not
// in scope where the JSX is written.
export type PositionFrame = "user" | "machine";

interface FrameRow {
	/** The axis field this frame reads. */
	field: "userPosition" | "machinePosition";
	/** The chip's text. Four letters each: the chip is one fixed width. */
	chip: string;
	/** Title and accessible name: what is shown, and what a click does. */
	says: string;
	/** Where the toggle goes from here. */
	next: PositionFrame;
}

export const POSITION_FRAMES: Readonly<Record<PositionFrame, Readonly<FrameRow>>> = {
	user: {
		field: "userPosition",
		chip: "USER",
		says: "Showing user coordinates — click for machine",
		next: "machine",
	},
	machine: {
		field: "machinePosition",
		chip: "MACH",
		says: "Showing machine coordinates — click for user",
		next: "user",
	},
};

/**
 * The number the Position card prints for one axis in one frame, to two
 * decimals. An axis the board has no position for reads 0.00.
 *
 * The card has two layouts and both print through here with the same frame
 * signal, so they cannot come to show different frames.
 */
export function axisReading(axis: Pick<Axis, "userPosition" | "machinePosition">, frame: PositionFrame): string {
	return (axis[POSITION_FRAMES[frame].field] ?? 0).toFixed(2);
}
