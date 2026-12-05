/**
 * The Position card shows USER coordinates (#226).
 *
 * Gabe, 2026-12-05: "the position card shows the machine coords instead of the
 * user coords. the user coords are move.axes[<axis number>].userPosition".
 * The two differ by the selected tool's offset, so on a toolchanger the card
 * was off by ~40 mm in X from what a G1 was asked for.
 *
 * The card is JSX and this workspace has no DOM harness (see
 * machine-card.test.ts), so the proof has two halves: the text the card prints
 * is a pure function tested here on an axis whose two positions differ, and
 * the card's own source is read to show BOTH orientations print through that
 * function and neither names the machine position.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { axisReading } from "../src/om/position.ts";

const cardTsx = readFileSync(fileURLToPath(new URL("../src/cards/PositionCard.tsx", import.meta.url)), "utf8");

test("the reading is the user position when the two positions differ", () => {
	// T0 on the bundled toolchanger: offset 40.273, so user 100 is machine 59.727.
	const axis = { userPosition: 100, machinePosition: 59.727 };
	assert.equal(axisReading(axis), "100.00");
});

test("positive control: the fixture's machine position would have printed differently", () => {
	assert.equal(axisReading({ userPosition: 59.727 }), "59.73");
});

test("an axis with no user position reads 0.00, as before", () => {
	assert.equal(axisReading({ userPosition: null }), "0.00");
});

test("the reading keeps two decimals and the sign", () => {
	assert.equal(axisReading({ userPosition: -57.927 }), "-57.93");
	assert.equal(axisReading({ userPosition: 5 }), "5.00");
});

/** The element a class marks, from its opening tag to its closing `</span>`. */
function span(source: string, className: string): string {
	const open = source.indexOf(`<span class="${className}">`);
	assert.notEqual(open, -1, `no <span class="${className}"> in PositionCard.tsx`);
	const close = source.indexOf("</span>", open);
	return source.slice(open, close);
}

test("the vertical layout's value prints the user reading", () => {
	assert.match(span(cardTsx, "dro-val"), /\{axisReading\(axis\)\}/);
});

test("the horizontal layout's value prints the user reading", () => {
	assert.match(span(cardTsx, "dro-h-val"), /\{axisReading\(axis\)\}/);
});

test("the card never names the machine position", () => {
	assert.doesNotMatch(cardTsx, /machinePosition/);
});

test("red check: the span reader finds the old text when it is there", () => {
	const old = '<span class="dro-val">\n\t{(axis.machinePosition ?? 0).toFixed(2)}<small>mm</small>\n</span>';
	assert.doesNotMatch(span(old, "dro-val"), /\{axisReading\(axis\)\}/);
	assert.match(old, /machinePosition/);
});
