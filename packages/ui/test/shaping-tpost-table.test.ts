/**
 * #286: the Shaping status card's tools table shows what each tool's
 * `tpost<N>.g` holds, and nothing from anywhere else.
 *
 * Gabe, 2026-12-10: "back in the table should be values written to the tpost
 * file. if you need extra info to populate it, put it in the tpost file as a
 * comment". The design he approved ("yes, build it"):
 *   - one row per tool, every row from THAT tool's tpost file;
 *   - Tool | Shaper | F | S from the M593 line, X | Y from a comment line SAVE
 *     writes beside it;
 *   - no M593 line: Shaper says "none" in red and the other cells are empty;
 *   - no comment line: X and Y are empty;
 *   - a file not read yet, or one that could not be read, says so as the
 *     SAVED line does.
 *
 * The pure half: the comment line, the row and its words. The service half
 * (which files are read, and when) is test/shaping-tpost-table-reads.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { savedText, savedTone, toolRowText, toolRowTone } from "../src/shaping/copy.ts";
import {
	configuredOf, findShapingLine, findShapingNote, macroReadOf, type MacroRead, parseShapingNote, shapingNoteLine, type ShapingNoteWrite, shapingNoteWrite, toolRowOf, writeShaping,
} from "../src/shaping/toolMacro.ts";
import { statusBodySource, whyConditional } from "./helpers/reservedSlot.ts";

const NOTE = "; dwc-ng shaping: X 16.9Hz z0.051, Y 17.6Hz z0.052, measured 2026-12-10";
const M593 = 'M593 P"zvddd" F52 S0.075';
const BOTH = { X: { f: 16.94, zeta: 0.0512 }, Y: { f: 17.61, zeta: 0.0518 } };

/* ---------------------------------------------------- the comment line */

test("the comment SAVE writes: both axes, one decimal of Hz, three of damping, and the date", () => {
	assert.equal(shapingNoteLine(BOTH, "2026-12-10T09:14:02"), NOTE);
});

test("an axis with no measured mode is left out, and so is a date that is not one", () => {
	assert.equal(shapingNoteLine({ X: BOTH.X, Y: null }, "2026-12-10"), "; dwc-ng shaping: X 16.9Hz z0.051, measured 2026-12-10");
	assert.equal(shapingNoteLine({ X: null, Y: BOTH.Y }, null), "; dwc-ng shaping: Y 17.6Hz z0.052");
	assert.equal(shapingNoteLine(BOTH, "yesterday"), "; dwc-ng shaping: X 16.9Hz z0.051, Y 17.6Hz z0.052");
});

test("no measurement, or one with no mode on either axis, writes no comment at all", () => {
	assert.equal(shapingNoteLine(null, "2026-12-10"), null);
	assert.equal(shapingNoteLine({ X: null, Y: null }, "2026-12-10"), null);
});

test("the comment reads back as what was written", () => {
	assert.deepEqual(parseShapingNote(NOTE), { X: { f: 16.9, zeta: 0.051 }, Y: { f: 17.6, zeta: 0.052 }, measured: "2026-12-10" });
	assert.deepEqual(parseShapingNote(shapingNoteLine({ X: null, Y: BOTH.Y }, null)!), { X: null, Y: { f: 17.6, zeta: 0.052 }, measured: null });
});

test("a hand-edited or malformed comment gives empty axes, never a throw", () => {
	const EMPTY = { X: null, Y: null, measured: null };
	for (const text of ["", ";", "; dwc-ng shaping:", "; dwc-ng shaping: X fast, Y slow", "; dwc-ng shaping: X Hz z, Y 1e9", "; dwc-ng shaping: \u0000￿", "M593", "; dwc-ng shaping: X -3Hz z0.05"]) {
		assert.deepEqual(parseShapingNote(text), EMPTY, JSON.stringify(text));
	}
	// One good axis beside a broken one is still read: the row shows what it can.
	assert.deepEqual(parseShapingNote("; dwc-ng shaping: X 16.9Hz z0.051, Y ??"), { X: { f: 16.9, zeta: 0.051 }, Y: null, measured: null });
	// Spacing and case a person might leave behind.
	assert.deepEqual(parseShapingNote(";DWC-NG shaping:  x 16.9 hz  z0.051"), { X: { f: 16.9, zeta: 0.051 }, Y: null, measured: null });
});

/* ------------------------------------------------------- the file write */

const WRITE: ShapingNoteWrite = { kind: "write", note: NOTE };
const REMOVE: ShapingNoteWrite = { kind: "remove" };
const KEEP: ShapingNoteWrite = { kind: "keep" };

test("SAVE on a file with an M593 line: the line is replaced and the comment sits directly above it", () => {
	const out = writeShaping('; tpost0\nM593 P"none"\nM400\n', M593, WRITE);
	assert.equal(out, `; tpost0\n${NOTE}\n${M593}\nM400\n`);
	assert.equal(findShapingLine(out), M593);
	assert.equal(findShapingNote(out), NOTE);
});

test("SAVE again replaces the comment, never adds a second one", () => {
	const once = writeShaping('M593 P"none"\n', M593, WRITE);
	const newer = "; dwc-ng shaping: X 20.0Hz z0.040";
	const twice = writeShaping(once, 'M593 P"ei2" F40 S0.1', { kind: "write", note: newer });
	assert.equal(twice, `${newer}\nM593 P"ei2" F40 S0.1\n`);
	assert.equal(twice.split("dwc-ng shaping:").length - 1, 1);
});

test("SAVE with no measurement writes no comment, and removes a stale one", () => {
	const stale = `${NOTE}\n${M593}\n`;
	assert.equal(writeShaping(stale, 'M593 P"ei2" F40 S0.1', REMOVE), 'M593 P"ei2" F40 S0.1\n');
	assert.equal(writeShaping("M400\n", M593, REMOVE), `M400\n${M593}\n`);
});

test("SAVE that does not know the tool's measurement keeps the comment as it is, and writes none where there is none", () => {
	assert.equal(writeShaping(`; tpost0\n${NOTE}\nM593 P"none"\nM400\n`, M593, KEEP), `; tpost0\n${NOTE}\n${M593}\nM400\n`);
	assert.equal(writeShaping('M593 P"none"\n', M593, KEEP), `${M593}\n`);
	assert.equal(writeShaping("M400\n", M593, KEEP), `M400\n${M593}\n`);
	// Exactly as it is: where a person left it, two of them, and CRLF.
	const far = `${NOTE}\r\nM400\r\n; dwc-ng shaping: X 1.0Hz z0.001\r\nM593 P"none"\r\n`;
	assert.equal(writeShaping(far, M593, KEEP), `${NOTE}\r\nM400\r\n; dwc-ng shaping: X 1.0Hz z0.001\r\n${M593}\r\n`);
});

test("positive control: the same file with REMOVE loses the comment that KEEP leaves", () => {
	const text = `${NOTE}\nM593 P"none"\n`;
	assert.equal(findShapingNote(writeShaping(text, M593, KEEP)), NOTE);
	assert.equal(findShapingNote(writeShaping(text, M593, REMOVE)), null);
});

test("the comment for a measurement: written when an axis has a mode, removed when none has", () => {
	assert.deepEqual(shapingNoteWrite(BOTH, "2026-12-10T09:14:02"), WRITE);
	assert.deepEqual(shapingNoteWrite({ X: null, Y: null }, "2026-12-10"), REMOVE);
});

test("a stale comment far from the M593 line, or two of them, all go", () => {
	const text = `${NOTE}\nM400\n; dwc-ng shaping: X 1.0Hz z0.001\nM593 P"none"\n`;
	assert.equal(writeShaping(text, M593, WRITE), `M400\n${NOTE}\n${M593}\n`);
});

test("an M593 inside an if block keeps its indent, and the comment takes the same one", () => {
	const out = writeShaping('if state.currentTool == 0\n  M593 P"none"\n', M593, WRITE);
	assert.equal(out, `if state.currentTool == 0\n  ${NOTE}\n  ${M593}\n`);
	assert.deepEqual(configuredOf(macroReadOf(out)), { kind: "shaper", type: "zvddd", F: 52, S: 0.075 }, "an if block still counts as saved");
});

test("a file with no M593 gets the comment and the line appended, and CRLF stays CRLF", () => {
	assert.equal(writeShaping("; created\n", M593, WRITE), `; created\n${NOTE}\n${M593}\n`);
	assert.equal(writeShaping('; a\r\nM593 P"none"\r\n', M593, WRITE), `; a\r\n${NOTE}\r\n${M593}\r\n`);
});

test("every other line is kept as it is, commented-out attempts included", () => {
	const text = `;M593 P"zvd" F52\nG4 P10\nM593 P"none" ; live\n; tail\n`;
	assert.equal(writeShaping(text, M593, REMOVE), `;M593 P"zvd" F52\nG4 P10\n${M593}\n; tail\n`);
});

/* ---------------------------------------------------------- the read */

test("a file's text reads as its M593 line and, when there is one, its comment", () => {
	assert.deepEqual(macroReadOf(`${NOTE}\n${M593}\n`), { kind: "line", line: M593, note: NOTE });
	assert.deepEqual(macroReadOf(`${M593}\n`), { kind: "line", line: M593 });
	assert.deepEqual(macroReadOf("M400\n"), { kind: "no-line" });
	assert.deepEqual(macroReadOf(`${NOTE}\nM400\n`), { kind: "no-line" }, "a comment with no M593 is not a shaper");
});

/* ----------------------------------------------------------- the row */

const line = (text: string, note?: string): MacroRead => (note === undefined ? { kind: "line", line: text } : { kind: "line", line: text, note });

test("a row from an M593 line and its comment: type, F, S, and both axes", () => {
	assert.deepEqual(toolRowOf(line(M593, NOTE)), {
		kind: "shaper", type: "zvddd", F: 52, S: 0.075,
		X: { f: 16.9, zeta: 0.051 }, Y: { f: 17.6, zeta: 0.052 }, measured: "2026-12-10",
	});
});

test("no comment line: X and Y are empty, and the M593 values still show", () => {
	assert.deepEqual(toolRowOf(line(M593)), { kind: "shaper", type: "zvddd", F: 52, S: 0.075, X: null, Y: null, measured: null });
});

test("a custom shaper, or an expression for F, has no F or S to show", () => {
	assert.deepEqual(toolRowOf(line('M593 P"custom" H0.3350:0.2641 T0.00972:0.02780')), { kind: "shaper", type: "custom", F: null, S: null, X: null, Y: null, measured: null });
	assert.deepEqual(toolRowOf(line('M593 P"zvd" F{global.hz}')), { kind: "shaper", type: "zvd", F: null, S: null, X: null, Y: null, measured: null });
});

// #288: the row's S is the SAVED line's S. One read of the line's S, in
// `shaperOfLine`; the row does not read the line a second time.
test("the row's F and S are the SAVED reading's F and S, and the row parses no parameter itself", () => {
	for (const text of [M593, 'M593 P"zvd" F40', 'M593 P"zvd" F40 S{global.zeta}', 'M593 P"custom" H0.3:0.2 T0.01:0.02', 'M593 P"ei2" F51.5 S0.05 ; S0.9']) {
		const row = toolRowOf(line(text, NOTE));
		const saved = configuredOf(line(text, NOTE));
		assert.equal(row.kind === "shaper" && saved.kind === "shaper" && row.F === saved.F && row.S === saved.S, true, text);
	}
	const source = readFileSync(new URL("../src/shaping/toolMacro.ts", import.meta.url), "utf8");
	const rowFn = source.slice(source.indexOf("export function toolRowOf("));
	assert.notEqual(rowFn, source.slice(-1), "the control: toolRowOf is there to read");
	assert.doesNotMatch(rowFn, /literalParam\(/, "toolRowOf parses no parameter");
	assert.equal(source.split('literalParam(code, "S")').length - 1, 1, "S is read from the line once");
});

test("red check: the same pattern sees a row that parses the line's S itself", () => {
	assert.match('S: literalParam(read.line.split(";")[0]!, "S"),', /literalParam\(/);
});

test("the row's kind is what SAVED says of the same read, for every state of the read", () => {
	const reads: MacroRead[] = [
		{ kind: "unread" }, { kind: "reading" }, { kind: "no-line" }, { kind: "absent" }, { kind: "unreadable" },
		line(M593, NOTE), line('M593 P"none"', NOTE), line("M593 F40", NOTE),
	];
	for (const read of reads) assert.equal(toolRowOf(read).kind, configuredOf(read).kind, JSON.stringify(read));
});

test("a row that is not a shaper carries nothing else: a comment beside M593 P\"none\" reaches no cell", () => {
	assert.deepEqual(toolRowOf(line('M593 P"none"', NOTE)), { kind: "none" });
	assert.deepEqual(toolRowOf({ kind: "absent" }), { kind: "none" });
	assert.deepEqual(toolRowOf({ kind: "reading" }), { kind: "pending" });
	assert.deepEqual(toolRowOf({ kind: "unreadable" }), { kind: "unknown" });
});

/* --------------------------------------------------------- the words */

test("the cells of a shaper row", () => {
	assert.deepEqual(toolRowText(toolRowOf(line(M593, NOTE))), { shaper: "ZVDDD", f: "52.0", s: "0.075", x: "16.9 / 0.051", y: "17.6 / 0.052" });
	assert.deepEqual(toolRowText(toolRowOf(line(M593))), { shaper: "ZVDDD", f: "52.0", s: "0.075", x: "", y: "" });
	assert.deepEqual(toolRowText(toolRowOf(line('M593 P"custom" H0.3:0.2 T0.01:0.02'))), { shaper: "CUSTOM", f: "", s: "", x: "", y: "" });
});

test("a row that is not a shaper says what SAVED says, in the Shaper cell, and the other cells are empty", () => {
	for (const read of [{ kind: "unread" }, { kind: "absent" }, { kind: "no-line" }, { kind: "unreadable" }, line('M593 P"none"')] as MacroRead[]) {
		const row = toolRowOf(read);
		assert.deepEqual(toolRowText(row), { shaper: savedText(configuredOf(read)), f: "", s: "", x: "", y: "" }, read.kind);
		assert.equal(toolRowTone(row), savedTone(configuredOf(read)), read.kind);
	}
});

test("the tone: no shaper in the file is red, every other row is normal", () => {
	assert.equal(toolRowTone({ kind: "none" }), "fault");
	assert.equal(toolRowTone({ kind: "pending" }), "normal");
	assert.equal(toolRowTone({ kind: "unknown" }), "normal");
	assert.equal(toolRowTone(toolRowOf(line(M593))), "normal");
});

/* ------------------------------------------------------------ the card */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const body = statusBodySource(cards);
const sheet = readFileSync(new URL("../src/cards/ShapingCards.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

/** The table's markup, from its region's opening tag to the table's close. */
function tableSource(source: string): string {
	const from = source.indexOf('<div class="shp-tools-region">');
	assert.notEqual(from, -1, "the table is in .shp-tools-region");
	return source.slice(from, source.indexOf("</table>", from));
}

test("the table is one row per tool the machine reports, between the picker and the Steps caption, in every state", () => {
	const table = tableSource(body);
	assert.match(table, /<tr><th>Tool<\/th><th>Shaper<\/th><th class="shp-num">F<\/th><th class="shp-num">S<\/th><th class="shp-num">X<\/th><th class="shp-num">Y<\/th><\/tr>/);
	assert.match(table, /<For each=\{tools\(\)\}>/, "one row per tool");
	assert.equal(body.split("<table").length - 1, 1);
	const at = body.indexOf('<div class="shp-tools-region">');
	assert.ok(body.indexOf('class="shp-tool-pick"') < at && at < body.indexOf('class="shp-active shp-steps-cap"'));
	assert.equal(whyConditional(body, /<div class="shp-tools-region">/), "");
});

test("every cell's value is the tool's tpost read and nothing else: no results file, no board, no selection", () => {
	const table = tableSource(body);
	assert.match(body, /const rowFor = \(n: number\): ToolRow => toolRowOf\(svc\.macroFor\(n\)\);/, "the row is made from the service's read of that tool's file");
	for (const other of ["resultsFor", "results()", "fingerprintOf", "running()", "saved()", "shaping()", "svc.tool()", "currentTool"]) {
		assert.equal(table.includes(other), false, other);
	}
	assert.doesNotMatch(table, /<Show|<Switch|<Match|aria-expanded|<button/, "one element per cell, no disclosure, no conditional cell");
});

test("red check: the same scan sees a results read and a conditional cell in a table that has them", () => {
	const bad = '<div class="shp-tools-region"><table><td>{fingerprintOf(svc.resultsFor(t.number))?.X}</td><Show when={x()}><td /></Show></table>';
	assert.equal(bad.includes("resultsFor"), true);
	assert.match(bad, /<Show/);
});

test("the Shaper cell is one element whose class alone carries the red", () => {
	const table = tableSource(body);
	assert.match(table, /<td class="shp-tools-shaper" classList=\{\{ "shp-saved-fault": toolRowTone\(rowFor\(t\.number\)\) === "fault" \}\}/);
	const rules = [...sheet.matchAll(/(?:^|\})\s*\.shp-tools td\.shp-saved-fault\s*\{([^}]*)\}/g)];
	assert.equal(rules.length, 1);
	assert.equal(rules[0]![1]!.trim().replace(/;$/, ""), "color: var(--fault)", "colour and nothing else, so the cell's box is the same in both tones");
});

test("a row's height is declared, and the region is still the 28u it was: rows filling in move nothing", () => {
	const row = [...sheet.matchAll(/(?:^|\})\s*\.shp-tools td\s*\{([^}]*)\}/g)];
	assert.equal(row.length, 1);
	const declared = row[0]![1]!.split(";").map(d => d.trim().replace(/\s+/g, " ")).filter(d => d !== "");
	assert.ok(declared.some(d => /^height: calc\([\d.]+ \* var\(--u\)\)$/.test(d)), "the cell declares its height in u");
	assert.ok(declared.some(d => /^line-height: calc\([\d.]+ \* var\(--u\)\)$/.test(d)), "and its line box");
	assert.ok(declared.includes("padding-top: 0") && declared.includes("padding-bottom: 0"), "so padding adds nothing to it");
	assert.match(sheet, /(?:^|\})\s*\.shp-tools-region\s*\{\s*height: calc\(28 \* var\(--u\)\);\s*\}/);
});
