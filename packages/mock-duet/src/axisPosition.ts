import type { Om } from "./snapshot.ts";

/**
 * Where an axis is, in the two frames RRF reports it in.
 *
 * `machinePosition` is where the head physically is. `userPosition` is what
 * the firmware calls that place for the selected tool: RRF subtracts the
 * tool's offset from the requested position (reference/duet-gcode.md, G10), so
 *
 *     machinePosition = userPosition − tools[currentTool].offsets[axisIndex]
 *
 * with no offset at all while no tool is selected. `offsets` is indexed by the
 * axis's index in `move.axes`.
 *
 * @invariant user-position-is-machine-plus-tool-offset
 * @rung 6  choke-point — `machinePosition` is the ONE stored fact. `bindAxes`
 *          replaces each axis's `userPosition` with a getter that computes it
 *          from that fact, `state.currentTool` and the tool's `offsets` at the
 *          moment it is read, and gives it no setter — so a write to
 *          `userPosition` throws a TypeError instead of storing a second
 *          number, and selecting a tool, restoring one from disk, starting a
 *          job or changing an offset cannot leave a stale user position
 *          behind: there is no re-derive step for a caller to leave out. The
 *          sole caller of `bindAxes` is the `om` setter on Machine, the only
 *          way a model becomes the served model. Writes to `machinePosition`
 *          go through `moveToUser` / `moveToMachine` here, held to this file
 *          by a source scan (test/axis-position.test.ts) that fails the suite
 *          on a position write anywhere else under src
 * @why #226: every writer set both fields to the same number, so the mock could
 *      not tell a UI that renders the user position from one that renders the
 *      machine position — the Position card showed the wrong one and UAT on the
 *      mock was blind to it. Storing both and re-deriving one "after a tool
 *      change" needs every site that changes the tool or an offset to
 *      remember the step, and there were already four (T, G10, the job start
 *      that selects tool 0, the persisted-state restore)
 * @debt promotion to 7 is a typed model: `Om` is `Record<string, any>` (the
 *       mock replays captures verbatim), so nothing at compile time stops a
 *       handler writing `machinePosition` directly, or replacing `move.axes`
 *       with objects that were never bound — the first is caught by the source
 *       scan after the fact, the second by nothing. An `Axis` class with a
 *       private position, minted only here, closes both.
 */

/** The selected tool's offset on one axis; 0 with no tool, no such tool or no entry. */
function toolOffset(om: Om, axisIndex: number): number {
	const offset = om.tools?.[om.state?.currentTool]?.offsets?.[axisIndex];
	return typeof offset === "number" ? offset : 0;
}

/**
 * Sums and differences of decimal millimetres pick up binary noise
 * (100 − 40.273 + 40.273 is not 100). A nanometre is far below anything a
 * G-code states, so rounding there removes the noise and nothing else.
 */
const tidy = (mm: number): number => Math.round(mm * 1e6) / 1e6;

/** Make every axis's `userPosition` a reading of its `machinePosition`. */
export function bindAxes(om: Om): void {
	const axes: Om[] = om.move?.axes ?? [];
	axes.forEach((axis, index) => {
		Object.defineProperty(axis, "userPosition", {
			enumerable: true, // still serialised, cloned and projected like any field
			configurable: true,
			get(): number | null {
				// A capture may hold null for an axis the board had no position for.
				return typeof axis.machinePosition === "number"
					? tidy(axis.machinePosition + toolOffset(om, index))
					: axis.machinePosition;
			},
		});
	});
}

/** Go to a position in user coordinates — what a G0/G1 word means. */
export function moveToUser(om: Om, axis: Om, user: number): void {
	const index = (om.move.axes as Om[]).indexOf(axis);
	if (index === -1) throw new Error("moveToUser: the axis is not one of this model's move.axes");
	axis.machinePosition = tidy(user - toolOffset(om, index));
}

/** Put the head at a physical position — an endstop, the dock. */
export function moveToMachine(axis: Om, machine: number): void {
	axis.machinePosition = machine;
}
