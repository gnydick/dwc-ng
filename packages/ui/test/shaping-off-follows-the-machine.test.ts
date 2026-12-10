/**
 * #258 round 5, then #286: what the screen says of the board's shaper follows
 * the MACHINE, and nothing else.
 *
 * Gabe, 2026-12-09, after switching shaping off on the printer and seeing the
 * screen still read the tool's results file: "the file shouldn't be the
 * source, the state of the machine should be the source". And: "applied is
 * the current setting, configured is when it is written to tpost" — so the
 * card's first line reads the shaper the board runs. It is captioned RUNNING
 * (Gabe, 2026-12-10, #286).
 *
 * The shaping-off warning that first carried this is gone (Gabe, 2026-12-10:
 * "and it doesn't need SHAPING IS OFF"). The RUNNING line is what says the
 * machine is unshaped now, and this file drives it instead.
 *
 * A real object-model store is driven the way a connector drives it, from
 * boot through the board's reports, and the row's words are read at each
 * step. The expectations are the board's own words ("none", a shaper's name),
 * not anything this code produced.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";

import { createOmStore } from "../src/om/store.ts";
import { emptyModel } from "../src/om/types.ts";
import * as copy from "../src/shaping/copy.ts";
import * as reading from "../src/shaping/shapingOff.ts";

const { runningText } = copy;
const { appliedTo, boardShaper } = reading;

const ZVDDD = { type: "zvddd", frequency: 16, damping: 0.1, amplitudes: [0.1, 0.2, 0.3, 0.25, 0.15], delays: [0, 0.03, 0.06, 0.09, 0.12] };
const NONE = { type: "none", frequency: 0, damping: 0, amplitudes: [], delays: [] };

test("the model boots with a shaper that is NOT REPORTED, which is not off", () => {
	assert.equal(emptyModel().move.shaping.type, "", "\"none\" is the board's word for off; the boot value must not be it");
	assert.equal(boardShaper(emptyModel().move.shaping), "unreported");
});

test("boot -> the board reports a shaper -> off -> a shaper again: the RUNNING line follows each report", () => {
	createRoot(dispose => {
		const store = createOmStore({ machineStore: () => null });
		// T0 selected, and T0 on the machine.
		const row = (): string => runningText(appliedTo(0, 0, store.om.move.shaping), 0);

		assert.equal(row(), "—", "a dash before the board has reported: it does not say none on no evidence");

		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: ZVDDD });
		assert.equal(row(), "ZVDDD · F16.0 · S0.100", "the board is running a shaper");

		// M593 P"none" from the console: only the board knows.
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: NONE });
		assert.equal(row(), "none");

		// M593 P"zvddd" F16 S0.1.
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: ZVDDD });
		assert.equal(row(), "ZVDDD · F16.0 · S0.100", "changed by the board's report and nothing else");
		dispose();
	});
});

test("a reload on a machine with shaping off: unreported until the model loads, then none", () => {
	createRoot(dispose => {
		const store = createOmStore({ machineStore: () => null });
		assert.equal(appliedTo(0, 0, store.om.move.shaping).kind, "unreported");
		store.events.onModelKey!("move", { axes: [], extruders: [], shaping: NONE });
		assert.equal(appliedTo(0, 0, store.om.move.shaping).kind, "none");
		dispose();
	});
});

test("the shaping-off warning is gone: neither its predicate nor its words are exported", () => {
	assert.equal("shapingIsOff" in reading, false, "shapingIsOff had one caller, the warning");
	assert.equal("shapingOffText" in copy, false, "the warning's words");
	// The control: the same check sees an export that is there.
	assert.equal("boardShaper" in reading, true);
	assert.equal("runningText" in copy, true);
});
