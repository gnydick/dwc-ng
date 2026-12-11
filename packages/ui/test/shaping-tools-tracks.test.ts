/**
 * #290: every column of the Shaping status card's tools table holds its widest
 * text at the table's 115u floor, and the room left over is the same in each.
 *
 * Gabe, 2026-12-10: "spacing in the shaping card's table is off. S column is
 * too narrow and X, Y columns are too wide".
 *
 * What was wrong, in numbers. F and S shared one 11u track. A cell pads 3u, so
 * the track held 8u of text, and "0.075" is 8.31u: at the floor the S figure
 * did not fit. X and Y were 27u each for 19.90u of text: 4.10u to spare, in
 * the two columns that needed it least.
 *
 * WHAT THE TEXTS ARE is read from the code: the header row from the card's
 * JSX, and each cell from `toolRowText` (shaping/copy.ts), which is the one
 * function the card renders a row through. A new wording there has no width
 * in the table below, and the test fails by name until it is measured.
 *
 * WHAT THIS IS NOT. node:test has no font, so how wide a text renders is a
 * MEASURED fixture, not a derived fact: headless Edge, scale 1 (u = 4px),
 * 2026-12-10, the Shaping screen on the mock. A change of font, of font size
 * or of the header's letter spacing moves every number in it, and this file
 * cannot see that. The figures are tabular (`.shp-table`), so one digit width
 * stands for all ten.
 *
 * The table is `table-layout: fixed` at `width: 100%`, so a card wider than
 * the floor scales every track by one factor. A text that fits at the floor
 * fits at every width above it.
 *
 * THE BOUND. F is sized for a frequency under 1000 Hz and S for a damping
 * under 10: one digit more is wider than the track at the floor, and the cell
 * ends in an ellipsis (`.shp-table td`).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { toolRowText } from "../src/shaping/copy.ts";
import { SHAPER_TYPES } from "../src/shaping/engine/shapers.ts";
import type { ToolRow } from "../src/shaping/toolMacro.ts";
import { declaredInlineSides, declaredU } from "./helpers/declaredLengths.ts";
import { statusBodySource } from "./helpers/reservedSlot.ts";

/** The scale the widths below were measured at: px per u. */
const PX_PER_U = 4;

/** A cell text measured whole, in px. */
const WORD_PX: Readonly<Record<string, number>> = {
	"reading tpost…": 93.078125,
	"tpost unknown": 92.671875,
	none: 31.375,
	ZVD: 26.5,
	ZVDD: 36.3125,
	ZVDDD: 46.140625,
	MZV: 29.265625,
	EI2: 18.359375,
	EI3: 18.359375,
	CUSTOM: 55.546875,
};

/** The pieces a figure or a tool name is made of, in px. Longest first. */
const GLYPH_PX: readonly (readonly [string, number])[] = [
	[" / ", 13.125],
	[".", 3.046875],
	["T", 7.34375],
	...[..."0123456789"].map(d => [d, 7.546875] as const),
];

/** A header, as the source spells it, measured as it renders (upper case,
 *  0.12em letter spacing), in px. */
const HEAD_PX: Readonly<Record<string, number>> = {
	Tool: 29.71875,
	Shaper: 47.390625,
	F: 6.84375,
	S: 7.921875,
	X: 7.921875,
	Y: 7.65625,
};

/** The rendered width of one cell text, in u. */
function cellU(text: string): number {
	const whole = WORD_PX[text];
	if (whole !== undefined) return whole / PX_PER_U;
	let px = 0;
	let rest = text;
	while (rest !== "") {
		const glyph = GLYPH_PX.find(([piece]) => rest.startsWith(piece));
		assert.ok(glyph !== undefined, `no measured width for the cell text ${JSON.stringify(text)}: measure it and add it to this file`);
		px += glyph![1];
		rest = rest.slice(glyph![0].length);
	}
	return px / PX_PER_U;
}

function headU(text: string): number {
	const px = HEAD_PX[text];
	assert.ok(px !== undefined, `no measured width for the header ${JSON.stringify(text)}: measure it and add it to this file`);
	return px! / PX_PER_U;
}

/** The widest figures a row is sized for: see THE BOUND in the file header. */
const WIDEST = { f: 999.9, zeta: 9.999 } as const;

/** Every kind of row that is not a shaper. The record is total over the
 *  union, so a kind added to `ToolRow` does not compile until it is here. */
const NOT_A_SHAPER: Readonly<Record<Exclude<ToolRow["kind"], "shaper">, true>> = { pending: true, none: true, unknown: true };

/** Every text each of the six columns can hold, by column, headers left out. */
function cellTexts(): string[][] {
	const rows: ToolRow[] = [
		...(Object.keys(NOT_A_SHAPER) as (keyof typeof NOT_A_SHAPER)[]).map(kind => ({ kind })),
		...[...SHAPER_TYPES, "custom"].map(type => ({
			kind: "shaper" as const,
			type,
			F: WIDEST.f,
			S: WIDEST.zeta,
			X: WIDEST,
			Y: WIDEST,
			measured: null,
		})),
	];
	const texts = rows.map(toolRowText);
	return [
		// The Tool cell is `T{t.number}` in the JSX; two digits is every tool
		// a board has.
		["T0", "T99"],
		texts.map(t => t.shaper),
		texts.map(t => t.f),
		texts.map(t => t.s),
		texts.map(t => t.x),
		texts.map(t => t.y),
	];
}

/** The tools table's source: its `<col>` classes and its header texts. */
function tableSource(): { readonly classes: string[]; readonly heads: string[] } {
	const body = statusBodySource(readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8"));
	const table = /<table class="shp-table shp-tools">[\s\S]*?<\/thead>/.exec(body);
	assert.ok(table !== null, "the tools table and its header row were not found");
	return {
		classes: [...table![0].matchAll(/<col class="([^"]+)" \/>/g)].map(m => m[1]!),
		heads: [...table![0].matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map(m => m[1]!),
	};
}

interface Column {
	readonly head: string;
	/** The widest thing in the column, with its cell's padding, in u. */
	readonly needU: number;
	readonly widest: string;
}

/** What each column must hold, from the texts and the declared padding. */
function columns(): Column[] {
	const { heads } = tableSource();
	const cells = cellTexts();
	assert.equal(heads.length, cells.length, "one header for each column of texts");
	const thPad = declaredInlineSides(".shp-table th", "padding");
	const tdPad = declaredInlineSides(".shp-table td", "padding");
	return heads.map((head, i) => {
		const candidates = [
			{ text: head, u: headU(head) + thPad.left + thPad.right },
			...cells[i]!.map(text => ({ text, u: cellU(text) + tdPad.left + tdPad.right })),
		];
		const widest = candidates.reduce((a, b) => (b.u > a.u ? b : a));
		return { head, needU: widest.u, widest: widest.text };
	});
}

/** The declared track of each column, in u, in column order. */
const declaredTracks = (): number[] => tableSource().classes.map(cls => declaredU(`.${cls}`, "width"));

/** A track is declared in whole or half u, so six tracks with a fixed sum
 *  cannot always be exactly even: half a u is the most they need differ. */
const EVEN_WITHIN_U = 0.5;

/** What is wrong with these tracks for these columns: one line each, or none. */
function faults(tracks: readonly number[], cols: readonly Column[]): string[] {
	assert.equal(tracks.length, cols.length, "one track for each column");
	const slack = tracks.map((track, i) => track - cols[i]!.needU);
	const said = (i: number): string => `${cols[i]!.head} is ${tracks[i]}u and its widest text ${JSON.stringify(cols[i]!.widest)} needs ${cols[i]!.needU.toFixed(2)}u (${slack[i]!.toFixed(2)}u to spare)`;
	const found = slack.flatMap((room, i) => (room < 0 ? [`does not fit: ${said(i)}`] : []));
	const least = slack.indexOf(Math.min(...slack));
	const most = slack.indexOf(Math.max(...slack));
	if (slack[most]! - slack[least]! > EVEN_WITHIN_U) found.push(`uneven: ${said(most)}, while ${said(least)}`);
	return found;
}

test("the tools table has a track for each role: S does not share F's", () => {
	const { classes, heads } = tableSource();
	assert.deepEqual(heads, ["Tool", "Shaper", "F", "S", "X", "Y"]);
	assert.equal(classes.length, heads.length, "one <col> for each header");
	assert.notEqual(classes[heads.indexOf("S")], classes[heads.indexOf("F")], "F is a frequency and S a damping: two forms, two tracks");
});

test("every tools-table column holds its widest text at the floor, with the same room to spare in each", () => {
	assert.deepEqual(faults(declaredTracks(), columns()), []);
});

/** The tools table's header cells and one body row's cells, each as its
 *  opening tag. */
function tableTags(): { readonly heads: string[]; readonly cells: string[] } {
	const body = statusBodySource(readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8"));
	const table = /<table class="shp-table shp-tools">[\s\S]*?<\/table>/.exec(body);
	assert.ok(table !== null, "the tools table was not found");
	const head = /<thead>[\s\S]*?<\/thead>/.exec(table![0])![0];
	const row = /<tbody>[\s\S]*?<tr>([\s\S]*?)<\/tr>/.exec(table![0])![1]!;
	return {
		heads: [...head.matchAll(/<th(?:\s[^>]*)?>/g)].map(m => m[0]),
		cells: [...row.matchAll(/<td(?:\s[^>]*)?>/g)].map(m => m[0]),
	};
}

// The numbers sit at the right of their column, and so do their captions: a
// right-aligned S beside a left-aligned X left only the two paddings between
// them (#290; Gabe, 2026-12-10: "yes right align X and Y").
test("F, S, X and Y are right-aligned, header and cells alike", () => {
	const { heads, cells } = tableTags();
	assert.equal(heads.length, 6);
	assert.equal(cells.length, 6);
	for (const i of [2, 3, 4, 5]) {
		assert.match(heads[i]!, /class="[^"]*\bshp-num\b/, `header ${i} is not right-aligned: ${heads[i]}`);
		assert.match(cells[i]!, /class="[^"]*\bshp-num\b/, `cell ${i} is not right-aligned: ${cells[i]}`);
	}
});

test("the widest texts are the ones the forms give", () => {
	assert.deepEqual(columns().map(c => c.widest), ["Tool", "reading tpost…", "999.9", "9.999", "999.9 / 9.999", "999.9 / 9.999"]);
});

test("red check — the tracks the table had before #290 fail both ways", () => {
	const before = faults([9, 30, 11, 11, 27, 27], columns());
	assert.ok(before.some(line => /^does not fit: S /.test(line)), before.join("\n"));
	assert.ok(before.some(line => /^uneven: /.test(line) && / (X|Y|Shaper) is /.test(line)), before.join("\n"));
});

test("red check — a text with no measured width fails by name", () => {
	assert.throws(() => cellU("no shaper"), /no measured width for the cell text "no shaper"/);
});
