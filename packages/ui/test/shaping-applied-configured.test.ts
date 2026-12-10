/**
 * #286: APPLIED is the shaper the board runs now; CONFIGURED is the shaper in
 * the tool's `tpost<N>.g`. Neither comes from the results file's record.
 *
 * Gabe, 2026-12-09: "applied is the current setting, configured is when it is
 * written to tpost"; of a shaper that was only sent: "applied if it is the
 * current state of the selected tool. configured if it is what is in the tpost
 * file. it can be neither/none"; and "yes, sent is applied."
 *
 * The pure half: the two readings and the words. The service half (when the
 * file is read) is test/shaping-configured-read.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cmd } from "../src/control/commands.ts";
import { appliedText, configuredText, toolProgressText } from "../src/shaping/copy.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { emptyResults, type ToolResults } from "../src/shaping/results.ts";
import { appliedTo } from "../src/shaping/shapingOff.ts";
import { configuredOf, type MacroRead, shaperOfLine } from "../src/shaping/toolMacro.ts";
import type { Shaping } from "../src/om/types.ts";
import { statusBodySource } from "./helpers/reservedSlot.ts";

const board = (type: string, frequency = 0, damping = 0.1): Shaping => ({ type, frequency, damping, amplitudes: [], delays: [] });
const ZVDDD: ShaperSpec = { type: "zvddd", F: hz(52), S: 0.075 };
const LINE = cmd.inputShaping(ZVDDD);
const line = (text: string): MacroRead => ({ kind: "line", line: text });

/* ------------------------------------------------------------------ applied */

test("applied is the board's shaper, for the selected tool when it is the machine's current tool", () => {
	assert.deepEqual(appliedTo(0, 0, board("zvddd", 52, 0.075)), { kind: "shaper", board: board("zvddd", 52, 0.075) });
});

test("applied is none when the board says shaping is off", () => {
	assert.deepEqual(appliedTo(0, 0, board("none")), { kind: "none" });
});

test("applied is not this tool's when the machine's current tool is another one, or no tool", () => {
	assert.deepEqual(appliedTo(1, 0, board("zvddd", 52)), { kind: "not-current" });
	assert.deepEqual(appliedTo(0, -1, board("zvddd", 52)), { kind: "not-current" });
});

test("a board that has not reported is neither: nothing is claimed before it speaks", () => {
	assert.deepEqual(appliedTo(0, -1, board("")), { kind: "unreported" });
	assert.deepEqual(appliedTo(0, 0, board("")), { kind: "unreported" });
});

test("the Applied words: the shaper, none, and why none for a tool that is not current", () => {
	assert.equal(appliedText({ kind: "shaper", board: board("zvddd", 52, 0.075) }, 0), "ZVDDD · F52.0 · S0.075");
	assert.equal(appliedText({ kind: "none" }, 0), "none");
	assert.match(appliedText({ kind: "not-current" }, 1), /^none\b.*T1 is not the current tool/);
	assert.equal(appliedText({ kind: "unreported" }, 0), "—");
	for (const kind of ["none", "not-current", "unreported"] as const) {
		assert.doesNotMatch(appliedText({ kind }, 0), /configured/i, "the board's state is never called configured");
	}
});

/* --------------------------------------------------------------- configured */

test("the line Apply writes reads back as the shaper it was written from", () => {
	assert.deepEqual(shaperOfLine(LINE), { kind: "shaper", type: "zvddd", F: 52 });
	assert.deepEqual(shaperOfLine('m593 p"EI2" f51.5 s0.05 ; tuned 12-01'), { kind: "shaper", type: "ei2", F: 51.5 });
	assert.deepEqual(shaperOfLine('M593 P"custom" H0.3350:0.2641 T0.00972:0.02780'), { kind: "shaper", type: "custom", F: null });
});

test("M593 P\"none\" configures shaping off", () => {
	assert.deepEqual(shaperOfLine('M593 P"none"'), { kind: "off" });
	assert.deepEqual(shaperOfLine(cmd.shapingOff()), { kind: "off" });
});

test("a line that cannot be read for certain is unknown, never none", () => {
	for (const text of ["M593", "M593 F40", "M593 P{var.kind} F40", 'M593 P"zvd" F{global.hz}', 'M593 P"wobble" F40', 'M593 ; P"zvd" F40']) {
		const got = shaperOfLine(text);
		// A literal type with an expression for F is still a known shaper type.
		if (text === 'M593 P"zvd" F{global.hz}') assert.deepEqual(got, { kind: "shaper", type: "zvd", F: null }, text);
		else assert.deepEqual(got, { kind: "unknown" }, text);
	}
});

test("what is configured, from every state of the file read", () => {
	assert.deepEqual(configuredOf({ kind: "unread" }), { kind: "pending" });
	assert.deepEqual(configuredOf({ kind: "reading" }), { kind: "pending" });
	assert.deepEqual(configuredOf(line(LINE)), { kind: "shaper", type: "zvddd", F: 52 });
	assert.deepEqual(configuredOf(line('M593 P"none"')), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "no-line" }), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "absent" }), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "unreadable" }), { kind: "unknown" }, "a failed read is not 'none'");
	assert.deepEqual(configuredOf(line("M593 F40")), { kind: "unknown" });
});

test("the Configured words", () => {
	assert.equal(configuredText({ kind: "shaper", type: "zvddd", F: 52 }), "ZVDDD F52.0");
	assert.equal(configuredText({ kind: "shaper", type: "custom", F: null }), "CUSTOM");
	assert.equal(configuredText({ kind: "none" }), "not configured");
	assert.equal(configuredText({ kind: "unknown" }), "tpost unknown");
	assert.equal(configuredText({ kind: "pending" }), "reading tpost…");
});

/* ----------------------------------------------------- the tools table word */

const withRecord: ToolResults = { ...emptyResults(0), applied: ZVDDD };

test("the results file's record does not make a tool read applied or configured", () => {
	const word = toolProgressText(withRecord, { kind: "none" });
	assert.equal(word, "not measured");
});

test("a shaper in the tpost file makes the tool read configured, with no record at all", () => {
	assert.equal(toolProgressText(emptyResults(0), { kind: "shaper", type: "zvddd", F: 52 }), "configured");
});

test("anything short of a read shaper leaves the tool on what was measured", () => {
	for (const c of [{ kind: "none" }, { kind: "unknown" }, { kind: "pending" }] as const) {
		assert.equal(toolProgressText(emptyResults(0), c), "not measured", c.kind);
	}
});

test("no arm of the tools table word is 'applied'", () => {
	const fp = { measurement: {} } as unknown as ToolResults;
	const words = [
		toolProgressText(emptyResults(0), { kind: "none" }),
		toolProgressText({ ...emptyResults(0), ...fp }, { kind: "none" }),
		toolProgressText(withRecord, { kind: "shaper", type: "zvddd", F: 52 }),
	];
	assert.deepEqual(words, ["not measured", "measured", "configured"]);
});

/* ------------------------------------------------------------- the card */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
const body = statusBodySource(cards);

test("the status card's first row is captioned Applied and reads the board through appliedTo", () => {
	assert.match(body, /<span class="shp-cap">Applied<\/span>/);
	assert.doesNotMatch(body, /<span class="shp-cap">Running<\/span>/);
	assert.match(body, /appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\)/);
	assert.doesNotMatch(cards, /no shaper configured/, "the board's state is not called configured");
});

test("the card never reads the results file's applied record", () => {
	assert.doesNotMatch(cards, /\.applied\b/, "no reader of the record is left in the cards");
	assert.match(body, /toolProgressText\(svc\.resultsFor\(tool\.number\), configured\(\)\)/);
	assert.match(body, /configuredOf\(svc\.macroFor\(svc\.tool\(\)\)\)/, "configured comes from the tpost read");
});

test("red check: the record pattern does match a card that reads it", () => {
	assert.match('if (r.applied !== null) return "applied";', /\.applied\b/);
});
