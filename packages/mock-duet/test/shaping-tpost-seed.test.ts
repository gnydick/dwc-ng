/**
 * The shaping scenario's tool macros (GitHub #286).
 *
 * The UI's Shaping status card shows one row per tool, and every cell of a row
 * is what that tool's `tpost<N>.g` holds: the M593 line, and a comment line
 * the UI's SAVE writes beside it. So the scenario seeds the three files an
 * operator has to be able to see side by side: a line with its comment, a
 * line with no comment, and a file with no line. A fourth tool has no file.
 *
 * The cross-workspace import is the point, as in accelerometer.test.ts: the
 * seed is read here by the UI's own parser, so the two cannot drift.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/machine.ts";
import { scenarios } from "../src/scenarios/index.ts";
import { loadCaptureFile } from "../src/capture.ts";
import { macroReadOf, toolMacroPath, toolRowOf } from "../../ui/src/shaping/toolMacro.ts";

const CAPTURE = new URL("../captures/om-snapshot-2026-07-12.json", import.meta.url);

function file(m: Machine, tool: number): string | null {
	const bytes = m.sd.read(toolMacroPath(tool));
	return bytes === null ? null : new TextDecoder().decode(bytes);
}

test("the shaping scenario seeds a tpost with a shaper and its comment, one with a shaper alone, one with neither, and leaves one tool without a file", () => {
	const m = new Machine(scenarios["shaping"], loadCaptureFile(CAPTURE));
	const rows = [0, 1, 2].map(n => toolRowOf(macroReadOf(file(m, n)!)));
	assert.deepEqual(rows[0], { kind: "shaper", type: "ei2", F: 52, S: 0.075, X: { f: 18.1, zeta: 0.049 }, Y: { f: 51.6, zeta: 0.075 }, measured: "2026-12-10" });
	assert.deepEqual(rows[1], { kind: "shaper", type: "zvd", F: 40, S: 0.1, X: null, Y: null, measured: null });
	assert.deepEqual(rows[2], { kind: "none" });
	assert.equal(file(m, 3), null, "T3 has no post-select macro: an ordinary machine");
});

test("positive control: a scenario that is not the shaping one seeds no tool macro", () => {
	const m = new Machine(scenarios["idle"], loadCaptureFile(CAPTURE));
	assert.deepEqual([0, 1, 2, 3].map(n => file(m, n)), [null, null, null, null]);
});
