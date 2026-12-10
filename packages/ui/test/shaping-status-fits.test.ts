/**
 * #286: the Shaping status card's coded size holds the content its own sheet
 * declares.
 *
 * The card gained a row (SAVED) and kept its 28u tools region, and its coded
 * rowSpan stayed at the number measured before either: the Steps list ran off
 * the bottom of the card. Asked whether the card should grow, the owner said
 * "yes grow the card" (Gabe, 2026-12-10).
 *
 * Every block on this card declares its height, so the content height is a
 * sum the sheet can be asked for. This file takes that sum and holds the
 * registry size to it.
 *
 * WHAT THIS IS NOT. It is a LOWER bound, not the measured floor. One row, the
 * Steps caption, declares a `min-height` and renders taller (its monospace
 * tool name sets the line box): 5.80u measured against 5u declared, on
 * 2026-12-10, headless Edge at scale 1. The measured floor is the number in
 * compose/defs.ts, and the Card Lab audit is what re-takes it. A size under
 * THIS sum is wrong whatever a browser says; a size at it can still be one
 * row short.
 *
 * `ShapingCards.tsx` is JSX and node:test cannot mount it, so the list of
 * blocks is read from the source text, as the other status-card tests do.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CARD_DEFS } from "../src/compose/defs.ts";
import { SHAPING_STEPS } from "../src/shaping/steps.ts";
import { declaredBlockSides, declaredU, uMultiple } from "./helpers/declaredLengths.ts";
import { statusBodySource } from "./helpers/reservedSlot.ts";

const cards = (): string => readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");

/**
 * The direct children of the body, in order: each one's class list, or its
 * tag where it carries no class (a control-flow component).
 *
 * A direct child is an element opened at the fragment's own indent, three
 * tabs. Everything deeper belongs to one of these.
 */
function bodyBlocks(): string[] {
	const body = statusBodySource(cards());
	const ret = /return \(\r?\n\t\t<>/.exec(body);
	assert.ok(ret !== null, "the component's fragment return was not found");
	const jsx = body.slice(ret!.index);
	return [...jsx.matchAll(/^\t\t\t<([A-Za-z]+)((?:\s+[^>\r\n]*)?)/gm)].map(m => {
		const cls = /class="([^"]*)"/.exec(m[2] ?? "");
		return cls === null ? m[1]! : cls[1]!;
	});
}

/** The blocks the sum below counts, and the one it leaves out (the message,
 *  which is in the tree only while there is an error to show: #98). */
const COUNTED = [
	"shp-active shp-reading",
	"shp-active shp-reading",
	"shp-active",
	"shp-tools-region",
	"shp-active shp-steps-cap",
	"shp-steps",
] as const;

/** One term of the sum, named so a failure can print the arithmetic. */
interface Term { readonly what: string; readonly u: number }

/** The card's declared content height, term by term, in u. */
function declaredTerms(): Term[] {
	const bodyPad = declaredBlockSides(".panel-body", "padding");
	const row = declaredBlockSides(".shp-active", "margin");
	const rowMin = declaredU(".shp-active", "min-height");
	const step = declaredBlockSides(".shp-step", "padding");
	const stepRow = Math.max(declaredU(".fb-tool", "height"), declaredU(".shp-chip", "height"));
	const gutter = uMultiple("var(--sp-card-gutter)");
	assert.ok(gutter !== null, "--sp-card-gutter must be a u-multiple");
	return [
		{ what: "body padding, top and bottom", u: bodyPad.top + bodyPad.bottom },
		{ what: "card head and its margin", u: declaredU(".card-head", "height") + declaredU(".card-head", "margin-bottom") },
		{ what: "RUNNING row and its margin", u: declaredU(".shp-reading", "height") + row.top + row.bottom },
		{ what: "SAVED row and its margin", u: declaredU(".shp-reading", "height") + row.top + row.bottom },
		{ what: "tool picker row and its margin", u: Math.max(rowMin, declaredU(".shp-tool-chip", "height")) + row.top + row.bottom },
		{ what: "tools region", u: declaredU(".shp-tools-region", "height") },
		{
			what: "Steps caption row and its margins (a minimum: see the file header)",
			u: declaredU(".shp-steps-cap", "margin-top") + Math.max(rowMin, declaredU(".shp-said", "height")) + row.bottom,
		},
		{ what: `${SHAPING_STEPS.length} step rows`, u: SHAPING_STEPS.length * (stepRow + step.top + step.bottom) },
		{ what: "the card's bottom gutter", u: gutter! },
	];
}

const sumOf = (terms: readonly Term[]): number => terms.reduce((total, term) => total + term.u, 0);
const arithmetic = (terms: readonly Term[]): string => terms.map(t => `${t.u}u ${t.what}`).join(" + ");

/** Does a card of `rowSpan` rows hold `contentU` of content? One row is 1u. */
const holds = (rowSpan: number, contentU: number): boolean => rowSpan >= Math.ceil(contentU);

test("the sum counts every block the status card always renders", () => {
	assert.deepEqual(
		bodyBlocks(),
		[...COUNTED, "Show"],
		"a block added to or taken from ShapingStatusBody must be added to or taken from the sum in this file",
	);
});

test("the status card's coded rowSpan holds the content height its sheet declares", () => {
	const terms = declaredTerms();
	const rowSpan = CARD_DEFS["shaping-status"].size.rowSpan;
	assert.ok(
		holds(rowSpan, sumOf(terms)),
		`shaping-status is ${rowSpan} rows and its sheet declares ${sumOf(terms)}u of content: ${arithmetic(terms)}`,
	);
});

test("red check — a card one row under the declared sum does not hold it", () => {
	const total = sumOf(declaredTerms());
	assert.equal(holds(Math.ceil(total), total), true);
	assert.equal(holds(Math.ceil(total) - 1, total), false);
});

test("red check — the sum found the card's large terms, not an empty sheet", () => {
	const terms = declaredTerms();
	for (const term of terms) assert.ok(term.u > 0, `${term.what} came out as ${term.u}u`);
	const steps = terms.find(t => t.what.endsWith("step rows"));
	assert.ok(steps !== undefined && steps.u >= SHAPING_STEPS.length * declaredU(".fb-tool", "height"));
});
