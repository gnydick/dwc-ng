/**
 * What the Position card prints, and in which frame (#226, #228).
 *
 * Gabe, 2026-12-05: "the position card shows the machine coords instead of the
 * user coords. the user coords are move.axes[<axis number>].userPosition" —
 * and then "put a toggle on that card to switch between user and machine",
 * placed as a chip in the card's title bar.
 *
 * The two frames differ by the selected tool's offset, ~40 mm in X on the
 * bundled toolchanger.
 *
 * The card is JSX and this workspace has no DOM harness (see
 * machine-card.test.ts), so the proof has two halves: the text the card prints
 * is a pure function tested here on an axis whose two positions differ, and
 * the card's own source is read to show BOTH orientations print through that
 * function with the one shared frame, and that the chip is wired.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { POSITION_FRAMES, axisReading, type PositionFrame } from "../src/om/position.ts";
import { appStyles } from "./helpers/styles.ts";

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const cardTsx = read("../src/cards/PositionCard.tsx");
const registryTsx = read("../src/compose/cards.tsx");
const appCss = appStyles().replace(/\/\*[\s\S]*?\*\//g, "");

// T0 on the bundled toolchanger: offset 40.273, so user 100 is machine 59.727.
const AXIS = { userPosition: 100, machinePosition: 59.727 };

// ---- the reading ----

test("USER prints the user position", () => {
	assert.equal(axisReading(AXIS, "user"), "100.00");
});

test("MACH prints the machine position", () => {
	assert.equal(axisReading(AXIS, "machine"), "59.73");
});

test("an axis with no position in the chosen frame reads 0.00", () => {
	assert.equal(axisReading({ userPosition: null, machinePosition: 5 }, "user"), "0.00");
	assert.equal(axisReading({ userPosition: 5, machinePosition: null }, "machine"), "0.00");
});

test("the reading keeps two decimals and the sign", () => {
	assert.equal(axisReading({ userPosition: -57.927, machinePosition: 0 }, "user"), "-57.93");
	assert.equal(axisReading({ userPosition: 0, machinePosition: 5 }, "machine"), "5.00");
});

// ---- the chip's words ----

test("each frame names itself, says what it shows and what a click does", () => {
	assert.equal(POSITION_FRAMES.user.chip, "USER");
	assert.equal(POSITION_FRAMES.machine.chip, "MACH");
	assert.match(POSITION_FRAMES.user.says, /user coordinates/i);
	assert.match(POSITION_FRAMES.user.says, /click for machine/i);
	assert.match(POSITION_FRAMES.machine.says, /machine coordinates/i);
	assert.match(POSITION_FRAMES.machine.says, /click for user/i);
});

test("the two chip labels are the same length, so one fixed width fits both", () => {
	const lengths = (Object.keys(POSITION_FRAMES) as PositionFrame[]).map(f => POSITION_FRAMES[f].chip.length);
	assert.deepEqual(lengths, [4, 4]);
});

// ---- the card's source ----

/** The element a class marks, from its opening tag to its closing `</span>`. */
function span(source: string, className: string): string {
	const open = source.indexOf(`<span class="${className}">`);
	assert.notEqual(open, -1, `no <span class="${className}"> in PositionCard.tsx`);
	const close = source.indexOf("</span>", open);
	return source.slice(open, close);
}

const READING = /\{axisReading\(axis, positionFrame\(\)\)\}/;

test("the vertical layout's value prints the reading in the shared frame", () => {
	assert.match(span(cardTsx, "dro-val"), READING);
});

test("the horizontal layout's value prints the reading in the shared frame", () => {
	assert.match(span(cardTsx, "dro-h-val"), READING);
});

test("the card names neither position field — the choice of field lives in om/position.ts alone", () => {
	assert.doesNotMatch(cardTsx, /machinePosition|userPosition/);
	assert.match(read("../src/om/position.ts"), /field: "userPosition"/);
	assert.match(read("../src/om/position.ts"), /field: "machinePosition"/);
});

test("red check: the span reader tells the old text from the new", () => {
	const old = '<span class="dro-val">\n\t{(axis.machinePosition ?? 0).toFixed(2)}<small>mm</small>\n</span>';
	assert.doesNotMatch(span(old, "dro-val"), READING);
	assert.match(old, /machinePosition|userPosition/);
});

// ---- the chip ----

/** The chip component's own source text. */
function chipSource(): string {
	const at = cardTsx.indexOf("export function PositionFrameChip");
	assert.notEqual(at, -1, "PositionCard.tsx exports PositionFrameChip");
	return cardTsx.slice(at);
}

test("the chip is the Position card's header action, declared in the registry", () => {
	const entry = /^\tposition: \{[^\n]*\},\r?$/m.exec(registryTsx)?.[0] ?? "";
	assert.match(entry, /body: ctx => <PositionBody /, "found the position entry, not an empty match");
	assert.match(entry, /actions: \(\) => <PositionFrameChip \/>/);
});

test("the chip is a button that toggles the frame and says what it shows", () => {
	const chip = chipSource();
	assert.match(chip, /<button\b/);
	assert.match(chip, /type="button"/);
	assert.match(chip, /class="frame-chip"/);
	assert.match(chip, /onClick=\{togglePositionFrame\}/);
	assert.match(chip, /title=\{POSITION_FRAMES\[positionFrame\(\)\]\.says\}/);
	assert.match(chip, /aria-label=\{POSITION_FRAMES\[positionFrame\(\)\]\.says\}/);
	assert.match(chip, /\{POSITION_FRAMES\[positionFrame\(\)\]\.chip\}/);
});

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
	const at = appCss.search(new RegExp(`(^|\\n)${selector.replace(".", "\\.")}\\s*\\{`));
	assert.notEqual(at, -1, `no ${selector} rule in app.css`);
	return appCss.slice(appCss.indexOf("{", at) + 1, appCss.indexOf("}", at));
}

const FIXED_WIDTH = /(^|[;\s])width:\s*calc\([\d.]+ \* var\(--u\)\)/;
const FIXED_HEIGHT = /(^|[;\s])height:\s*calc\(([\d.]+) \* var\(--u\)\)/;
/** Any border declaration that draws one. `border-radius` takes no layout space. */
const DRAWN_BORDER = /(^|[;\s])border(?!-radius)(-[\w-]+)?:(?!\s*none)/;

test("the chip has one fixed size in u, so neither label can move the header", () => {
	const css = rule(".frame-chip");
	assert.match(css, FIXED_WIDTH);
	assert.match(css, FIXED_HEIGHT);
	assert.match(css, /box-sizing:\s*border-box/);
	assert.match(css, /white-space:\s*nowrap/);
	assert.match(css, /(^|[;\s])padding:\s*0\s*;/);
	assert.doesNotMatch(css, DRAWN_BORDER, "a ring is an inset box-shadow, never a border");
	assert.match(css, /box-shadow:\s*inset/);
});

test("the chip is shorter than the header it sits in", () => {
	const height = Number(FIXED_HEIGHT.exec(rule(".frame-chip"))![2]);
	const head = Number(/--sp-head-h:\s*calc\(([\d.]+) \* var\(--u\)\)/.exec(read("../src/index.css"))![1]);
	assert.ok(height < head, `chip ${height}u must fit the ${head}u header`);
});

test("red check: the rule patterns reject a content-sized chip and a bordered one", () => {
	assert.doesNotMatch("min-width: calc(12 * var(--u)); padding: 0 calc(2 * var(--u));", FIXED_WIDTH);
	assert.match("border: 1px solid red;", DRAWN_BORDER);
	assert.match("color: red; border-left: 1px solid red;", DRAWN_BORDER);
	assert.doesNotMatch("border: none; border-radius: 4px;", DRAWN_BORDER);
});
