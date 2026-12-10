/**
 * #258, round 5: the shaping-off warning follows the MACHINE, and nothing else.
 *
 * Gabe, 2026-12-09, after switching shaping off on the printer and seeing no
 * warning because T0's results file said a shaper was applied: "the file
 * shouldn't be the source, the state of the machine should be the source".
 * And: "applied is the current setting, configured is when it is written to
 * tpost" — so the warning reads the APPLIED shaper, which is the board's.
 *
 * A real object-model store is driven the way a connector drives it, from
 * boot through the board's reports, and the warning's words are read at each
 * step. The expectations are the board's own words ("none", a shaper's name),
 * not anything this code produced.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";

import { createOmStore } from "../src/om/store.ts";
import { emptyModel } from "../src/om/types.ts";
import { shapingOffText } from "../src/shaping/copy.ts";
import { boardShaper, shapingIsOff } from "../src/shaping/shapingOff.ts";

const ZVDDD = { type: "zvddd", frequency: 16, damping: 0.1, amplitudes: [0.1, 0.2, 0.3, 0.25, 0.15], delays: [0, 0.03, 0.06, 0.09, 0.12] };
const NONE = { type: "none", frequency: 0, damping: 0, amplitudes: [], delays: [] };

test("the model boots with a shaper that is NOT REPORTED, which is not off", () => {
	assert.equal(emptyModel().move.shaping.type, "", "\"none\" is the board's word for off; the boot value must not be it");
	assert.equal(boardShaper(emptyModel().move.shaping), "unreported");
});

test("boot -> the board reports a shaper -> off -> a shaper again: the warning follows each report", () => {
	createRoot(dispose => {
		const store = createOmStore({ machineStore: () => null });
		const warning = (): string => shapingOffText(shapingIsOff(store.om.move.shaping));

		assert.equal(warning(), "", "nothing before the board has reported: no flash on load");

		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: ZVDDD });
		assert.equal(warning(), "", "the board is running a shaper");

		// M593 P"none" from the console: only the board knows.
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: NONE });
		assert.match(warning(), /SHAPING IS OFF/);

		// M593 P"zvddd" F16 S0.1.
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: ZVDDD });
		assert.equal(warning(), "", "cleared by the board's report and nothing else");
		dispose();
	});
});

test("a reload on a machine with shaping off: nothing until the model loads, then the warning", () => {
	createRoot(dispose => {
		const store = createOmStore({ machineStore: () => null });
		assert.equal(shapingIsOff(store.om.move.shaping), false);
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: NONE });
		assert.equal(shapingIsOff(store.om.move.shaping), true);
		dispose();
	});
});
