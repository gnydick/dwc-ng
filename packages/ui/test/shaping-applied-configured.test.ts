/**
 * #286: RUNNING is the shaper the board runs now; SAVED is the shaper in the
 * tool's `tpost<N>.g`. Neither comes from the results file's record.
 *
 * Gabe, 2026-12-09: "applied if it is the current state of the selected tool.
 * configured if it is what is in the tpost file. it can be neither/none".
 * Gabe, 2026-12-10, of how the card says it: "this whole point of applied,
 * configured, running, is all confusing and should be removed from the
 * interface and replaced with a simple two line status / RUNNING: <running in
 * memory for current tool> / SAVED: <value from tpost> / that table we were
 * just discussing should be removed from the card".
 *
 * The pure half: the two readings and the words. The service half (when the
 * file is read) is test/shaping-configured-read.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { cmd } from "../src/control/commands.ts";
import * as copy from "../src/shaping/copy.ts";
import { runningText, savedText, savedTone } from "../src/shaping/copy.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { appliedTo } from "../src/shaping/shapingOff.ts";
import { type Configured, configuredOf, findShapingLine, type MacroRead, shaperOfLine } from "../src/shaping/toolMacro.ts";
import type { Shaping } from "../src/om/types.ts";
import { statusBodySource, whyConditional } from "./helpers/reservedSlot.ts";

const board = (type: string, frequency = 0, damping = 0.1): Shaping => ({ type, frequency, damping, amplitudes: [], delays: [] });
const ZVDDD: ShaperSpec = { type: "zvddd", F: hz(52), S: 0.075 };
const LINE = cmd.inputShaping(ZVDDD);
const line = (text: string): MacroRead => ({ kind: "line", line: text });

/* ------------------------------------------------------------------ running */

test("running is the board's shaper, for the selected tool when it is the machine's current tool", () => {
	assert.deepEqual(appliedTo(0, 0, board("zvddd", 52, 0.075)), { kind: "shaper", board: board("zvddd", 52, 0.075) });
});

test("running is none when the board says shaping is off", () => {
	assert.deepEqual(appliedTo(0, 0, board("none")), { kind: "none" });
});

test("running is not this tool's when the machine's current tool is another one, or no tool", () => {
	assert.deepEqual(appliedTo(1, 0, board("zvddd", 52)), { kind: "not-current" });
	assert.deepEqual(appliedTo(0, -1, board("zvddd", 52)), { kind: "not-current" });
});

test("a board that has not reported is neither: nothing is claimed before it speaks", () => {
	assert.deepEqual(appliedTo(0, -1, board("")), { kind: "unreported" });
	assert.deepEqual(appliedTo(0, 0, board("")), { kind: "unreported" });
});

test("the RUNNING words: the shaper, none, and why none for a tool that is not current", () => {
	assert.equal(runningText({ kind: "shaper", board: board("zvddd", 52, 0.075) }, 0), "ZVDDD · F52.0 · S0.075");
	assert.equal(runningText({ kind: "none" }, 0), "none");
	assert.match(runningText({ kind: "not-current" }, 1), /^none\b.*T1 is not the current tool/);
	assert.equal(runningText({ kind: "unreported" }, 0), "—");
});

/* -------------------------------------------------------------------- saved */

test("the line Apply writes reads back as the shaper it was written from", () => {
	assert.deepEqual(shaperOfLine(LINE), { kind: "shaper", type: "zvddd", F: 52, S: 0.075 });
	assert.deepEqual(shaperOfLine('m593 p"EI2" f51.5 s0.05 ; tuned 12-01'), { kind: "shaper", type: "ei2", F: 51.5, S: 0.05 });
	assert.deepEqual(shaperOfLine('M593 P"custom" H0.3350:0.2641 T0.00972:0.02780'), { kind: "shaper", type: "custom", F: null, S: null });
});

// #288 (Gabe, 2026-12-10: "yes, add S to SAVED").
test("the damping is the line's literal S: no S and an expression S are both null, never a default", () => {
	assert.deepEqual(shaperOfLine('M593 P"zvd" F40'), { kind: "shaper", type: "zvd", F: 40, S: null }, "no S on the line");
	assert.deepEqual(shaperOfLine('M593 P"zvd" F40 S{global.zeta}'), { kind: "shaper", type: "zvd", F: 40, S: null }, "an expression");
	assert.deepEqual(shaperOfLine('M593 P"zvd" F40 ; S0.2'), { kind: "shaper", type: "zvd", F: 40, S: null }, "an S in the comment is not a parameter");
	// The control: the same line with a literal S reads it.
	assert.deepEqual(shaperOfLine('M593 P"zvd" F40 S0.2'), { kind: "shaper", type: "zvd", F: 40, S: 0.2 });
});

test("M593 P\"none\" configures shaping off", () => {
	assert.deepEqual(shaperOfLine('M593 P"none"'), { kind: "off" });
	assert.deepEqual(shaperOfLine(cmd.shapingOff()), { kind: "off" });
});

test("a line that cannot be read for certain is unknown, never none", () => {
	for (const text of ["M593", "M593 F40", "M593 P{var.kind} F40", 'M593 P"zvd" F{global.hz}', 'M593 P"wobble" F40', 'M593 ; P"zvd" F40']) {
		const got = shaperOfLine(text);
		// A literal type with an expression for F is still a known shaper type.
		if (text === 'M593 P"zvd" F{global.hz}') assert.deepEqual(got, { kind: "shaper", type: "zvd", F: null, S: null }, text);
		else assert.deepEqual(got, { kind: "unknown" }, text);
	}
});

test("what is saved, from every state of the file read", () => {
	assert.deepEqual(configuredOf({ kind: "unread" }), { kind: "pending" });
	assert.deepEqual(configuredOf({ kind: "reading" }), { kind: "pending" });
	assert.deepEqual(configuredOf(line(LINE)), { kind: "shaper", type: "zvddd", F: 52, S: 0.075 });
	assert.deepEqual(configuredOf(line('M593 P"none"')), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "no-line" }), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "absent" }), { kind: "none" });
	assert.deepEqual(configuredOf({ kind: "unreadable" }), { kind: "unknown" }, "a failed read is not 'none'");
	assert.deepEqual(configuredOf(line("M593 F40")), { kind: "unknown" });
});

// Gabe, 2026-12-10: "yes, an if block counts as saved".
test("an M593 line inside an if block, or any other meta-command block, is the saved shaper", () => {
	const saved = (text: string): Configured => {
		const found = findShapingLine(text);
		return configuredOf(found === null ? { kind: "no-line" } : line(found));
	};
	const ZVD = { kind: "shaper", type: "zvd", F: 40, S: 0.1 };
	assert.deepEqual(saved('if state.currentTool == 0\n  M593 P"zvd" F40 S0.1\n'), ZVD, "two spaces under if");
	assert.deepEqual(saved('if global.shape\n\tM593 P"zvd" F40 S0.1\n'), ZVD, "a tab under if");
	assert.deepEqual(saved('if global.a\n  if global.b\n    M593 P"zvd" F40 S0.1\n'), ZVD, "nested");
	assert.deepEqual(saved('if global.a\n  M400\nelif global.b\n  M593 P"zvd" F40 S0.1\nelse\n  M400\n'), ZVD, "under elif");
	assert.deepEqual(saved('while iterations < 1\n  M593 P"zvd" F40 S0.1\n'), ZVD, "under while");
	assert.deepEqual(saved('if global.a\r\n  M593 P"zvd" F40 S0.1\r\n'), ZVD, "a file with CRLF line ends");
	// The control: a block with no M593 in it saves none, and a commented line does not count.
	assert.deepEqual(saved("if global.a\n  M400\n"), { kind: "none" });
	assert.deepEqual(saved('if global.a\n  ;M593 P"zvd" F40 S0.1\n'), { kind: "none" });
});

test("the SAVED words", () => {
	assert.equal(savedText({ kind: "shaper", type: "zvddd", F: 17.5, S: 0.1 }), "ZVDDD · F17.5 · S0.100");
	assert.equal(savedText({ kind: "shaper", type: "custom", F: null, S: null }), "CUSTOM");
	assert.equal(savedText({ kind: "none" }), "none");
	assert.equal(savedText({ kind: "unknown" }), "tpost unknown");
	assert.equal(savedText({ kind: "pending" }), "reading tpost…");
});

// #288: a part the file does not give as a plain number is left out. No
// default is shown in its place.
test("the SAVED words leave out an F or an S the tpost line does not give", () => {
	assert.equal(savedText({ kind: "shaper", type: "zvd", F: 40, S: null }), "ZVD · F40.0");
	assert.equal(savedText({ kind: "shaper", type: "zvd", F: null, S: 0.1 }), "ZVD · S0.100");
	assert.equal(savedText(configuredOf(line('M593 P"zvd" F40'))), "ZVD · F40.0", "through the read: no S on the line");
	assert.equal(savedText(configuredOf(line('M593 P"zvd" F40 S{global.zeta}'))), "ZVD · F40.0", "through the read: an expression S");
});

// #288: the two lines are read one above the other, so one shaper is the same
// characters on both.
test("SAVED says a shaper in the characters RUNNING says it in", () => {
	for (const [type, F, S] of [["zvddd", 17.5, 0.1], ["ei2", 52, 0.075], ["mzv", 100, 0.05]] as const) {
		const text = cmd.inputShaping({ type, F: hz(F), S });
		assert.equal(savedText(configuredOf(line(text))), runningText(appliedTo(0, 0, board(type, F, S)), 0), text);
	}
});

test("red check: the same comparison sees a tpost whose damping is not the board's", () => {
	const saved = savedText(configuredOf(line(cmd.inputShaping({ type: "zvddd", F: hz(17.5), S: 0.1 }))));
	assert.notEqual(saved, runningText(appliedTo(0, 0, board("zvddd", 17.5, 0.075)), 0));
	assert.notEqual(saved, runningText(appliedTo(0, 0, board("zvddd", 18, 0.1)), 0));
});

const RUNNINGS = [{ kind: "shaper", board: board("zvddd", 52, 0.075) }, { kind: "none" }, { kind: "not-current" }, { kind: "unreported" }] as const;
const SAVEDS: readonly Configured[] = [{ kind: "shaper", type: "zvddd", F: 52, S: 0.075 }, { kind: "shaper", type: "custom", F: null, S: null }, { kind: "none" }, { kind: "unknown" }, { kind: "pending" }];
/** The two words the owner took off the card (Gabe, 2026-12-10). */
const OLD_WORDS = /applied|configured/i;

test("no RUNNING or SAVED reading says 'applied' or 'configured'", () => {
	for (const r of RUNNINGS) assert.doesNotMatch(runningText(r, 1), OLD_WORDS, r.kind);
	for (const c of SAVEDS) assert.doesNotMatch(savedText(c), OLD_WORDS, c.kind);
});

test("red check: the same pattern sees the word the SAVED line used to say", () => {
	assert.match("not configured", OLD_WORDS);
	assert.match("Applied", OLD_WORDS);
});

test("the old words' functions are gone, not left beside the new ones", () => {
	for (const name of ["appliedText", "configuredText", "configuredTone", "toolProgressText"]) {
		assert.equal(name in copy, false, name);
	}
	// The control: the same check sees an export that is there.
	assert.equal("savedText" in copy, true);
});

/* ------------------------------------------------------ the SAVED line's colour */

// Gabe, 2026-12-10: "just make "no shaper configured" red and the other
// values the normal color".
test("the SAVED tone: no shaper in the tpost file is a fault, every other reading is normal", () => {
	assert.equal(savedTone({ kind: "none" }), "fault");
	assert.equal(savedTone({ kind: "shaper", type: "zvddd", F: 17.5, S: 0.1 }), "normal");
	assert.equal(savedTone({ kind: "shaper", type: "custom", F: null, S: null }), "normal");
	assert.equal(savedTone({ kind: "unknown" }), "normal", "a tpost that could not be read is not a tpost with no shaper");
	assert.equal(savedTone({ kind: "pending" }), "normal", "nor is one still being read");
});

/* ------------------------------------------------------------- the card */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const body = statusBodySource(cards);

// No tone class on RUNNING: it has no red state and no dimmed one (Gabe,
// 2026-12-10: "yes normal color"). The one class that follows the reading is
// the typeface.
const RUNNING_VALUE = '<span class="shp-running" classList={{ "shp-mono": running().kind === "shaper" }}>{runningText(running(), svc.tool())}</span>';
const SAVED_VALUE = '<span class="shp-saved" classList={{ "shp-mono": saved().kind === "shaper", "shp-saved-fault": savedTone(saved()) === "fault" }} title={savedHover()}>{savedText(saved())}</span>';
const row = (caption: string, value: string): string => `<p class="shp-active shp-reading">\n\t\t\t\t<span class="shp-cap shp-reading-cap">${caption}</span>\n\t\t\t\t${value}\n\t\t\t</p>`;
const RUNNING_ROW = row("RUNNING", RUNNING_VALUE);
const SAVED_ROW = row("SAVED", SAVED_VALUE);
const escape = (text: string): RegExp => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

/**
 * Why a status body is not the two-line status, or "" when it is.
 *
 * Two rows, RUNNING then SAVED, each a caption and ONE value element whose
 * class alone follows the reading, both rendered in every state, and nothing
 * else in the card captioned as a reading.
 */
function whyNotTwoLines(source: string): string {
	const rows = source.split('<p class="shp-active shp-reading">').length - 1;
	if (rows !== 2) return `${rows} reading rows, not two`;
	if (!source.includes(`${RUNNING_ROW}\n\t\t\t${SAVED_ROW}`)) return "the rows are not RUNNING then SAVED, one caption and one value element each";
	for (const [name, r] of [["RUNNING", RUNNING_ROW], ["SAVED", SAVED_ROW]] as const) {
		const why = whyConditional(source, escape(r));
		if (why !== "") return `${name}: ${why}`;
	}
	return "";
}

const wrap = (rows: string): string => `export function ShapingStatusBody() {\n\treturn (\n\t\t<>\n\t\t\t${rows}\n\t\t</>\n\t);\n}\n`;

test("the status card opens with two lines, RUNNING then SAVED, one element each, in every state", () => {
	assert.equal(whyNotTwoLines(body), "");
});

test("red check: the same predicate refuses a missing line, a swapped element, a second value and a class decided in the card", () => {
	const both = `${RUNNING_ROW}\n\t\t\t${SAVED_ROW}`;
	assert.equal(whyNotTwoLines(wrap(both)), "", "the control: the plain two rows pass");
	assert.match(whyNotTwoLines(wrap(RUNNING_ROW)), /1 reading rows/);
	assert.match(whyNotTwoLines(wrap(`${SAVED_ROW}\n\t\t\t${RUNNING_ROW}`)), /not RUNNING then SAVED/);
	assert.match(whyNotTwoLines(wrap(`<Show when={saved().kind !== "pending"}>\n\t\t\t${both}</Show>`)), /inside <Show>/);
	assert.match(whyNotTwoLines(wrap(both.replace(SAVED_VALUE, `${SAVED_VALUE}<span class="shp-saved">x</span>`))), /not RUNNING then SAVED/);
	assert.match(whyNotTwoLines(wrap(both.replace('savedTone(saved()) === "fault"', 'saved().kind === "none"'))), /not RUNNING then SAVED/);
	assert.match(whyNotTwoLines(wrap(both.replace("RUNNING", "Applied"))), /not RUNNING then SAVED/);
});

test("the readings come from the board and from the tpost read, and the hover is the file's own line", () => {
	assert.match(body, /const running = \(\): Applied => appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\);/);
	assert.match(body, /const saved = createMemo\(\(\) => configuredOf\(svc\.macroFor\(svc\.tool\(\)\)\)\);/, "saved comes from the tpost read");
	assert.match(body, /read\.kind === "line" \? `\$\{toolMacroPath\(svc\.tool\(\)\)\}: \$\{read\.line\}`/, "the hover shows the M593 line the file holds");
});

/** The JSX text and string literals of a source: what could reach the screen. */
function shownText(source: string): string {
	const code = source.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
	const text = [...code.matchAll(/>([^<>{}]+)</g)].map(m => m[1]!);
	const strings = [...code.matchAll(/"([^"\n]*)"|`([^`]*)`/g)].map(m => m[1] ?? m[2]!);
	return [...text, ...strings].join("\n");
}

test("the status card shows neither 'applied' nor 'configured': not as JSX text, not in a string", () => {
	assert.doesNotMatch(shownText(body), OLD_WORDS);
});

test("red check: the same reading of the source sees a caption and a string that say them", () => {
	assert.match(shownText(wrap('<span class="shp-cap">Applied</span>')), OLD_WORDS);
	assert.match(shownText(wrap('<b title="not configured" />')), OLD_WORDS);
	assert.doesNotMatch(shownText(wrap("{/* applied */}<b>{appliedTo(x)}</b>")), OLD_WORDS, "the control: a comment and an identifier are not text");
});

// The tools table. Three rulings in one day (Gabe, 2026-12-10): off the card;
// then "no put the table back, but don't populate it we need to chat about
// it"; then "back in the table should be values written to the tpost file".
// What it holds now is pinned in test/shaping-tpost-table.test.ts. What stays
// here is that nothing the FIRST table used came back with it.
test("nothing the old table used is back: no results read, no disclosure, no state word", () => {
	assert.doesNotMatch(body, /aria-expanded/, "the status card holds no disclosure");
	for (const gone of ["MacroLine", "ModeCell", "macroOpen", "toggleMacro", "toolProgressText", "shownTool", "shownRows", "resultsFor", "shp-macro-row", "shp-state", "shp-configured", "shp-applied", "shp-nil\": running"]) {
		assert.equal(cards.includes(gone), false, gone);
	}
	assert.match(body, /class="shp-tool-pick" role="group"/, "the tool picker stays");
	assert.equal(cards.split("=> svc.setTool(").length - 1, 1, "and is still the one caller of setTool");
	assert.equal(cards.split("svc.setTool(").length - 1, 2, "the other mention is the file header's note about this grep");
});

test("the card never reads the results file's applied record", () => {
	assert.doesNotMatch(cards, /\.applied\b/, "no reader of the record is left in the cards");
});

test("red check: the record pattern does match a card that reads it", () => {
	assert.match('if (r.applied !== null) return "applied";', /\.applied\b/);
});

/* -------------------------------------------------------------- the sheet */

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

/** Why a reading row's box could follow its text, or "" when it cannot. */
function whyTheRowCanMove(rowRule: readonly string[], valueRule: readonly string[]): string {
	if (!rowRule.some(d => /^height: calc\([\d.]+ \* var\(--u\)\)$/.test(d))) return "the row declares no height in u";
	// `width: 0` beside the grow: `min-width: 0` alone leaves a nowrap line's
	// min-content in the card's width stop (cards/ShapingCards.css `.shp-said`).
	for (const need of ["white-space: nowrap", "overflow: hidden", "text-overflow: ellipsis", "flex: 1 1 auto", "width: 0", "min-width: 0"]) {
		if (!valueRule.includes(need)) return `the value does not declare ${need}`;
	}
	if (!valueRule.some(d => /^line-height: calc\([\d.]+ \* var\(--u\)\)$/.test(d))) return "the value declares no line box in u";
	return "";
}

test("each reading row declares its height, and its value is one clipped line that sets no width", () => {
	assert.equal(whyTheRowCanMove(rule(sheet, ".shp-reading"), rule(sheet, ".shp-running, .shp-saved")), "");
	assert.ok(rule(sheet, ".shp-reading-cap").some(d => /^flex: 0 0 calc\([\d.]+ \* var\(--u\)\)$/.test(d)), "the caption is a declared track, so the two values start at one x");
});

test("red check: the same predicate refuses a row with no height and a value that can wrap or widen", () => {
	const value = ["flex: 1 1 auto", "width: 0", "min-width: 0", "line-height: calc(5 * var(--u))", "white-space: nowrap", "overflow: hidden", "text-overflow: ellipsis"];
	assert.equal(whyTheRowCanMove(["height: calc(5 * var(--u))"], value), "", "the control");
	assert.match(whyTheRowCanMove(["min-height: calc(5 * var(--u))"], value), /no height/);
	assert.match(whyTheRowCanMove(["height: calc(5 * var(--u))"], value.filter(d => d !== "white-space: nowrap")), /nowrap/);
	assert.match(whyTheRowCanMove(["height: calc(5 * var(--u))"], value.filter(d => d !== "width: 0")), /does not declare width: 0/);
});

test("the SAVED line is the normal text colour, and red only for the fault tone, by existing tokens", () => {
	assert.deepEqual(rule(sheet, ".shp-saved"), ["color: var(--silk)"]);
	assert.deepEqual(rule(sheet, ".shp-saved.shp-saved-fault"), ["color: var(--fault)"]);
	assert.ok(sheet.indexOf(".shp-saved.shp-saved-fault {") > sheet.indexOf(".shp-saved {"), "the fault tone is declared after the normal one");
});

test("the fault tone is a colour and nothing else, so it cannot move the line's box", () => {
	assert.equal(whyToneMovesTheBox(rule(sheet, ".shp-saved.shp-saved-fault")), "");
});

test("red check: the same predicate refuses a fault rule that also changes the type", () => {
	const css = ".x { }\n.shp-saved.shp-saved-fault { color: var(--fault); font-weight: 700; }";
	assert.match(whyToneMovesTheBox(rule(css, ".shp-saved.shp-saved-fault")), /font-weight: 700/);
	assert.equal(whyToneMovesTheBox(["color: var(--fault)"]), "", "the control");
});

// Gabe, 2026-12-10, asked "Should RUNNING show "none" in the normal colour,
// like SAVED?": "yes normal color".
test("the RUNNING line is the normal text colour in every reading: one colour rule, and no tone rule", () => {
	assert.deepEqual(rule(sheet, ".shp-running"), ["color: var(--silk)"]);
	assert.doesNotMatch(sheet, /\.shp-running[.:\[]/, "no second rule can recolour the line by class or state");
});

test("red check: the same pattern sees a tone rule on a line that has one", () => {
	assert.match(sheet, /\.shp-saved[.:\[]/, "SAVED does have a fault tone");
});

// How the 115u is split between the six tracks is #290's, and it is held by
// test/shaping-tools-tracks.test.ts from the texts each column shows.
test("the table keeps the region and the track sum it had: 28u tall, 115u of columns", () => {
	assert.deepEqual(rule(sheet, ".shp-tools-region"), ["height: calc(28 * var(--u))"]);
	const widths = [".shp-c-tool", ".shp-c-saved", ".shp-c-freq", ".shp-c-damping", ".shp-c-axis", ".shp-c-axis"].map(sel => {
		const found = /^width: calc\(([\d.]+) \* var\(--u\)\)$/.exec(rule(sheet, sel).join(";"));
		assert.notEqual(found, null, `${sel} declares one width in u`);
		return Number(found![1]);
	});
	assert.equal(widths.reduce((a, b) => a + b, 0), 115, "the card's column floor was these tracks: the sum does not move");
});

test("the sheet holds no rule for the disclosure and the state cell the table does not have", () => {
	for (const gone of [".shp-configured", ".shp-applied", ".shp-macro-row", ".shp-open", ".shp-c-open", ".shp-c-mode", ".shp-c-state", ".shp-state", ".shp-mode-f", ".shp-sub"]) {
		assert.doesNotMatch(sheet, new RegExp(`\\${gone}(?![\\w-])`), gone);
	}
	assert.match(sheet, /\.shp-scroll(?![\w-])/, "the control: the same pattern sees a class that is there");
});
