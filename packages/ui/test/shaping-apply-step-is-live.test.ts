/**
 * #286: the Steps list's Apply tick is the LIVE board reading, and nothing
 * else.
 *
 * Gabe, 2026-12-10: "apply always means it has taken effect, it is live. has
 * nothing to do with written to config. if there is a control on the page that
 * writes to tpost, it should save SAVE".
 *
 * So the tick is the reading the RUNNING line shows (`appliedTo`, for the
 * selected tool when it is the machine's current tool). Nothing in the
 * results file ticks it (the file holds no applied record), and neither does
 * the tpost file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import type { MachineNow } from "../src/shaping/evidence/evidence.ts";
import * as productsModule from "../src/shaping/evidence/products.ts";
import { emptyResults, type ToolResults } from "../src/shaping/results.ts";
import { appliedTo, type Applied } from "../src/shaping/shapingOff.ts";
import * as steps from "../src/shaping/steps.ts";
import type { Shaping } from "../src/om/types.ts";
import { statusBodySource } from "./helpers/reservedSlot.ts";

const { productsFor } = productsModule;
const { nextStep } = steps;

const board = (type: string, frequency = 0, damping = 0.1): Shaping => ({ type, frequency, damping, amplitudes: [], delays: [] });
const NOW: MachineNow = { tool: 0, accelMmPerS2: 6000 };
/** A tool's results. They hold no applied record (#286; shaping/results.ts
 *  `the-results-file-holds-no-applied-record`), so the tick has the board
 *  alone to follow. */
const RECORDED: ToolResults = emptyResults(0);

type Assemble = (file: unknown, running: Applied) => steps.WorkflowProducts;
/** The one assembler of the five products, looked up by name so a missing one
 *  fails an assertion and not the module link. */
const assemble: Assemble = (file, running) => {
	const fn = (productsModule as unknown as { workflowProducts?: Assemble }).workflowProducts;
	assert.equal(typeof fn, "function", "evidence/products.ts must export workflowProducts");
	return fn!(file, running);
};

/** Is the Apply row ticked, for these results and this board? */
function applyTicked(r: ToolResults, running: Applied): boolean {
	const products = assemble(productsFor(r, NOW, () => ""), running);
	const flow = nextStep(() => ({ refusal: null, present: true, offered: true, busy: false, products }));
	return flow.byStep.apply.done;
}

test("a shaper running on the board for the selected, current tool ticks Apply, with no record at all", () => {
	assert.equal(applyTicked(emptyResults(0), appliedTo(0, 0, board("zvd", 40))), true);
});

test("nothing in the results file ticks Apply: the board says none", () => {
	assert.equal(applyTicked(RECORDED, appliedTo(0, 0, board("none"))), false);
});

test("nor does it for a tool that is not the machine's current tool, or a board that has not reported", () => {
	assert.equal(applyTicked(RECORDED, appliedTo(0, 1, board("zvd", 40))), false, "the board's shaper is another tool's");
	assert.equal(applyTicked(RECORDED, appliedTo(0, -1, board("zvd", 40))), false, "no tool on the machine");
	assert.equal(applyTicked(RECORDED, appliedTo(0, 0, board(""))), false, "nothing is claimed before the board speaks");
});

test("the tick follows the board both ways with the same file", () => {
	const seen = [board("none"), board("ei2", 52, 0.075), board("none")].map(b => applyTicked(RECORDED, appliedTo(0, 0, b)));
	assert.deepEqual(seen, [false, true, false]);
});

test("the file's products carry no applied product: there is nothing there for the record to arrive in", () => {
	assert.equal("applied" in productsFor(RECORDED, NOW, () => ""), false);
	// The control: the same check sees a product the file does give.
	assert.equal("fingerprint" in productsFor(RECORDED, NOW, () => ""), true);
});

/* ------------------------------------------------------------- the card */

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");

/** Why a status body's Apply tick could come from somewhere other than the
 *  RUNNING reading, or "" when it cannot. */
function whyNotLive(body: string): string {
	if (!/const running = \(\): Applied => appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\);/.test(body)) return "the card has no RUNNING reading";
	if (!/const products = createMemo\(\(\) => workflowProducts\(productsFor\([^;]*\), running\(\)\)\);/.test(body)) return "the products are not assembled with running()";
	return "";
}

test("the status card assembles the step products with the same reading its RUNNING line shows", () => {
	assert.equal(whyNotLive(statusBodySource(cards)), "");
});

test("red check: the same predicate refuses products made from the file alone, or from a second reading", () => {
	const wrap = (products: string): string => `export function ShapingStatusBody() {\n\tconst running = (): Applied => appliedTo(svc.tool(), props.ctx.om.om.state.currentTool, shaping());\n\t${products}\n}\n`;
	assert.equal(whyNotLive(wrap("const products = createMemo(() => workflowProducts(productsFor(selected(), svc.machineNow(), spec => cmd.inputShaping(spec as never)), running()));")), "", "the control");
	assert.match(whyNotLive(wrap("const products = createMemo(() => productsFor(selected(), svc.machineNow(), spec => cmd.inputShaping(spec as never)));")), /not assembled with running/);
	assert.match(whyNotLive(wrap("const products = createMemo(() => workflowProducts(productsFor(selected(), svc.machineNow(), x), appliedTo(0, 0, shaping())));")), /not assembled with running/);
});

/* -------------------------------------------- the control that writes tpost */

/** The label of the control that carries out one kind of apply: the idle arm of
 *  its `armed() === how ? "Confirm" : <label>` expression. */
function controlLabel(source: string, how: "send" | "macro"): string {
	const at = new RegExp(`\\{armed\\(\\) === "${how}" \\? "Confirm" : ([^}]*)\\}`).exec(source);
	assert.notEqual(at, null, `the ${how} control must still arm to Confirm`);
	return at![1]!;
}

test("the one control that writes the tpost file is labelled SAVE, and the one that sends M593 live is not renamed", () => {
	const start = cards.indexOf("export function ShapingApplyBody");
	assert.notEqual(start, -1, "ShapingApplyBody must still exist under this name");
	const apply = cards.slice(start);
	assert.equal(controlLabel(apply, "macro"), '"SAVE"');
	assert.equal(controlLabel(apply, "send"), '"Send now"');
	assert.doesNotMatch(cards, /Write tpost/, "no control anywhere on the screen is still labelled Write tpost");
	assert.equal(cards.split("svc.applyShaper(").length - 1, 1, "and there is one caller of the write: this card");
});

test("red check: the same reading sees the label the control used to carry", () => {
	const old = '{armed() === "macro" ? "Confirm" : `Write tpost${svc.tool()}.g`}';
	assert.notEqual(controlLabel(old, "macro"), '"SAVE"');
	assert.match(old, /Write tpost/);
});
