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
import { appliedText, configuredText, configuredTone, toolProgressText } from "../src/shaping/copy.ts";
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

/* ------------------------------------------------- the Configured line's colour */

// Gabe, 2026-12-10: "just make "no shaper configured" red and the other
// values the normal color".
test("the Configured tone: no shaper in the tpost file is a fault, every other reading is normal", () => {
	assert.equal(configuredTone({ kind: "none" }), "fault");
	assert.equal(configuredTone({ kind: "shaper", type: "zvddd", F: 17.5 }), "normal");
	assert.equal(configuredTone({ kind: "shaper", type: "custom", F: null }), "normal");
	assert.equal(configuredTone({ kind: "unknown" }), "normal", "a tpost that could not be read is not a tpost with no shaper");
	assert.equal(configuredTone({ kind: "pending" }), "normal", "nor is one still being read");
});

const SPAN = '<span class="shp-sub shp-configured" classList={{ "shp-configured-fault": configuredTone(configured()) === "fault" }}>{configuredText(configured())}</span>';

/** Why a card's Configured line is not ONE element whose class alone follows
 *  the tone, or "" when it is. */
function whyNotOneElement(source: string): string {
	const cells = source.split('class="shp-sub shp-configured"').length - 1;
	if (cells !== 1) return `${cells} Configured elements, not one`;
	if (!source.includes(SPAN)) return "the element's class does not come from configuredTone";
	const cell = /<td class="shp-state"(?:(?!<\/td>)[\s\S])*<\/td>/.exec(source);
	if (cell === null || !cell[0].includes(SPAN)) return "the element is not in the state cell";
	if (/<(?:Show|Switch|Match)[\s>]/.test(cell[0])) return "the state cell swaps elements";
	return "";
}

test("the Configured line is one element in every state: the tone changes its class and nothing else", () => {
	assert.equal(whyNotOneElement(cards), "");
});

test("red check: the same predicate refuses a swapped element, a second element and a class decided in the card", () => {
	const cell = (inner: string): string => `<td class="shp-state" title={configuredHover()}>${inner}</td>`;
	assert.equal(whyNotOneElement(cell(SPAN)), "", "the control: the plain element passes");
	assert.match(whyNotOneElement(cell(`<Show when={configured().kind !== "none"}>${SPAN}</Show>`)), /swaps elements/);
	assert.match(whyNotOneElement(cell(`${SPAN}<span class="shp-sub shp-configured">x</span>`)), /2 Configured elements/);
	assert.match(whyNotOneElement(cell('<span class="shp-sub shp-configured" classList={{ "shp-configured-fault": configured().kind === "none" }}>x</span>')), /does not come from configuredTone/);
});

const sheet = readFileSync(new URL("../src/cards/ShapingCards.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the one rule with exactly this selector, as `property: value` strings. */
function rule(css: string, selector: string): string[] {
	const escaped = selector.replace(/[.[\]"=]/g, "\\$&");
	const blocks = [...css.matchAll(new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, "g"))];
	assert.equal(blocks.length, 1, `${selector} must be declared exactly once`);
	return blocks[0]![1]!.split(";").map(d => d.trim().replace(/\s+/g, " ")).filter(d => d !== "");
}

/** Why a fault rule could change the line's box, or "" when it is colour alone. */
function whyToneMovesTheBox(declarations: readonly string[]): string {
	const other = declarations.filter(d => !d.startsWith("color:"));
	return other.length === 0 ? "" : `it also declares ${other.join("; ")}`;
}

test("the Configured line is the normal text colour, and red only for the fault tone, by existing tokens", () => {
	assert.ok(rule(sheet, ".shp-configured").includes("color: var(--silk)"), "the card's normal text colour, not the dimmed one");
	assert.ok(sheet.indexOf(".shp-configured {") > sheet.indexOf(".shp-sub {"), "declared after .shp-sub, whose dimmed colour it replaces at equal specificity");
	assert.deepEqual(rule(sheet, ".shp-configured.shp-configured-fault"), ["color: var(--fault)"]);
	assert.doesNotMatch(sheet.slice(sheet.indexOf(".shp-configured {"), sheet.indexOf(".shp-configured {") + 600), /#[0-9a-f]{3,8}\b/i, "no hex beside the tokens");
});

test("the fault tone is a colour and nothing else, so it cannot move the line's box", () => {
	assert.equal(whyToneMovesTheBox(rule(sheet, ".shp-configured.shp-configured-fault")), "");
});

test("red check: the same predicate refuses a fault rule that also changes the type", () => {
	const css = ".x { }\n.shp-configured.shp-configured-fault { color: var(--fault); font-weight: 700; }";
	assert.match(whyToneMovesTheBox(rule(css, ".shp-configured.shp-configured-fault")), /font-weight: 700/);
	assert.equal(whyToneMovesTheBox(["color: var(--fault)"]), "", "the control");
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
