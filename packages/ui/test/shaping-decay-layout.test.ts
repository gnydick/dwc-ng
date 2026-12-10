/**
 * The Decay card's two layouts (#266).
 *
 * Vertical (the default, and the only layout before #266): the capture table
 * is below the graph and the graph's size follows the card's WIDTH. Horizontal
 * (the ⇄ state of the header toggle every two-layout card has): the capture
 * table is to the right of the graph and the graph's size follows the card's
 * HEIGHT. Gabe, 2026-12-09: "split the card vertically below the graph. then
 * the bottom part goes to the left of the top" · "Table on the right" · the
 * verdict "Under the graph".
 *
 * WHAT THIS SUITE CAN SEE, AND WHAT IT CANNOT. There is no DOM here. These
 * tests read the card's definition, its markup as source and its stylesheet as
 * text, so they hold the STRUCTURE: which control picks the layout, that both
 * layouts are built from one copy of the markup, and which length the graph's
 * width is written in. They cannot see a rendered pixel. That the graph in
 * fact grows with the card's height, and that a click on a row still picks it
 * in both layouts, is the browser run against mock-duet that #266 was
 * accepted on — not this file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CARD_DEFS } from "../src/compose/defs.ts";
import { sheetText } from "./helpers/styles.ts";

const BODY_SRC = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");

/** The Decay body's own source: from its declaration to the next section. */
function decayBody(src: string): string {
	const from = src.indexOf("export function ShapingDecayBody(");
	const to = src.indexOf("4. sweep", from);
	assert.ok(from >= 0 && to > from, "the Decay body and the section after it are where this test looks for them");
	return src.slice(from, to);
}

const stripComments = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, "");

/** The declarations of the ONE rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
	const text = stripComments(css);
	const found: string[] = [];
	for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
		if (m[1]!.trim().replace(/\s+/g, " ") === selector) found.push(m[2]!);
	}
	assert.equal(found.length, 1, `exactly one rule for "${selector}", found ${found.length}`);
	return found[0]!;
}

const count = (text: string, needle: string): number => text.split(needle).length - 1;

const LAB = sheetText("cards/ShapingCards.css");

test("the Decay card's layout is picked by the toggle every two-layout card has", () => {
	assert.equal(CARD_DEFS["shaping-decay"].orientationToggle, true);
	// The control this reuses, alive on a card that had it before #266.
	assert.equal(CARD_DEFS.position.orientationToggle, true);
	// Sweep is out of scope ("i see the sweep already scales"): no toggle there.
	assert.equal(CARD_DEFS["shaping-sweep"].orientationToggle, undefined);
});

test("the body reads the slot's orientation and keeps no layout state of its own", () => {
	const body = decayBody(BODY_SRC);
	// `ok(test)`, not `match`: a failed match prints the whole body.
	assert.ok(/props\.ctx\.orientation\(\)\s*===\s*"horizontal"/.test(body), "the layout switch reads ctx.orientation()");
	assert.ok(!/createSignal<Orientation>/.test(body), "a second copy of the orientation could disagree with the header's");
});

test("both layouts are built from ONE copy of the markup, so the pick is the same code in each", () => {
	const body = decayBody(BODY_SRC);
	// One of each. A second copy of the table for the second layout is how the
	// two would come to pick, tick or filter differently.
	assert.equal(count(body, `class="shp-table shp-captures"`), 1, "one capture table");
	assert.equal(count(body, "onClick={() => pick(row)}"), 1, "one pick handler");
	assert.equal(count(body, "<DecayChart "), 1, "one chart");
	assert.equal(count(body, `class="shp-decay-note"`), 1, "one verdict");
	// The counter can count: the same needle run over two copies says two.
	assert.equal(count(body + body, "onClick={() => pick(row)}"), 2);
});

test("horizontal: graph, facts and verdict on the left, the capture browser on the right", () => {
	const body = decayBody(BODY_SRC);
	const h = body.indexOf(`<div class="shp-decay-h">`);
	const left = body.indexOf(`<div class="shp-decay-top">{graphPart()}</div>`);
	const right = body.indexOf(`<div class="shp-decay-list">{listPart()}</div>`);
	assert.ok(h >= 0, "the horizontal wrapper");
	assert.ok(left > h, "the graph block is inside it");
	assert.ok(right > left, "the capture browser comes AFTER the graph block: source order is left to right");

	// What each part holds, by where it starts and ends in the source.
	const graphFrom = body.indexOf("const graphPart = ");
	const listFrom = body.indexOf("const listPart = ");
	assert.ok(graphFrom >= 0 && listFrom > graphFrom, "the two parts are declared, graph first");
	const graph = body.slice(graphFrom, listFrom);
	const list = body.slice(listFrom, h);
	for (const cls of ["shp-decay-figure", "shp-decay-stage", "shp-decay-side", "shp-decay-note"]) {
		assert.ok(graph.includes(`class="${cls}"`), `${cls} is in the graph part`);
		assert.ok(!list.includes(`class="${cls}"`), `${cls} is not in the list part`);
	}
	for (const cls of ["shp-decay-controls", "shp-decay-filter", "shp-listing-note", "shp-scroll", "shp-batch", "shp-batch-note"]) {
		assert.ok(list.includes(`class="${cls}"`), `${cls} is in the list part`);
		assert.ok(!graph.includes(`class="${cls}"`), `${cls} is not in the graph part`);
	}
	// The verdict is UNDER the graph: after the figure, inside the same part.
	assert.ok(graph.indexOf(`class="shp-decay-note"`) > graph.indexOf(`class="shp-decay-figure"`));
});

test("vertical is today's layout: the same parts, in today's order, with no wrapper", () => {
	const body = decayBody(BODY_SRC);
	// The fallback of the layout switch is the two parts bare, graph first —
	// the body's children are then exactly the ones they were before #266.
	assert.ok(/fallback=\{<>\{graphPart\(\)\}\{listPart\(\)\}<\/>\}/.test(body), "the fallback is the two parts, bare");
});

test("horizontal: the graph's width is written in the card's HEIGHT and nothing else", () => {
	const stage = rule(LAB, ".shp-decay-h .shp-decay-stage");
	const width = /(?:^|;)\s*width:\s*([^;]+);/.exec(stage)?.[1] ?? "";
	assert.match(width, /100cqh/, `the width follows the container's height: ${width}`);
	assert.doesNotMatch(width, /cqw|cqi|%|vw/, `and not its width: ${width}`);
	// It does not grow into spare width — that is the table's.
	assert.match(stage, /flex:\s*0 1 auto/);
	// cqh means something only inside a size container, and the wrapper is it.
	const wrapper = rule(LAB, ".shp-decay-h");
	assert.match(wrapper, /container-type:\s*size/);
	assert.match(wrapper, /flex-direction:\s*row/);
	// A size container reports no content size, so it states both floors.
	assert.match(wrapper, /min-height:\s*calc\(/);
	assert.match(wrapper, /min-width:\s*calc\(/);
	// The table takes the remaining width.
	assert.match(rule(LAB, ".shp-decay-list"), /flex:\s*1 1 0/);
});

test("vertical: the graph's width still follows the card's WIDTH", () => {
	// Unchanged by #266, and pinned so the horizontal rule cannot be written
	// onto the base selector by mistake.
	const stage = rule(LAB, ".shp-decay-stage");
	assert.match(stage, /flex:\s*1 1 0/);
	assert.doesNotMatch(stage, /cqh/);
});
