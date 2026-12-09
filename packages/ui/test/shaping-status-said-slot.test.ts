/**
 * #272: what ABORT did is said in a slot that is ALWAYS on the Shaping status
 * card, in the Steps caption row, and never in the message line under the step
 * list.
 *
 * #254 put the ABORT sentence in `.shp-msg`, which is mounted only when it has
 * something to say (#98). Its arrival added a line to the bottom of the card
 * (Gabe, 2026-12-09: "it effectively resized the content. that's
 * unacceptable"). Measured on the mock before this change: the card body's
 * scrollHeight went 460 -> 484 px on ABORT and back on RESET.
 *
 * Three properties, and each has a check here that is shown able to fail:
 *   1. the slot is in the tree in every state — no control flow around it;
 *   2. its box is a function of the ROW, never of its text;
 *   3. the ABORT sentence has no route into the mounted-on-demand line.
 *
 * `ShapingCards.tsx` is JSX and node:test cannot mount it (the same limit
 * `shaping-status-dead-space.test.ts` records), so 1 and 3 read the source
 * text. The measured half — every element's rectangle identical before ABORT,
 * after ABORT and after RESET — is the mock UAT recorded on the ticket.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { statusMessageText } from "../src/shaping/copy.ts";

const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

function statusBodySource(source: string): string {
	const start = source.indexOf("export function ShapingStatusBody");
	assert.notEqual(start, -1, "ShapingStatusBody must still exist under this name");
	const next = source.indexOf("export function", start + 1);
	return next === -1 ? source.slice(start) : source.slice(start, next);
}

const SLOT = /<span class="shp-said"[^>]*>\{said\(\)\}<\/span>/;
/** Solid's control-flow components: anything that can take a child out of the tree. */
const FLOW = ["Show", "For", "Index", "Switch", "Match", "Suspense", "ErrorBoundary", "Dynamic"];

/**
 * Why the slot is not unconditionally rendered, or "" when it is.
 *
 * Unconditional means: it is in the component's returned JSX, no control-flow
 * component is open around it, and it is not inside a `{…}` expression (which
 * is where `cond && <span/>` and a ternary would have to live).
 */
function whyConditional(body: string): string {
	// The component's own return opens a fragment; the `return (` of a row
	// callback further down does not.
	const ret = /return \(\r?\n\t\t<>/.exec(body);
	if (ret === null) return "the component's fragment return was not found";
	const jsx = body.slice(ret.index);
	const at = jsx.search(SLOT);
	if (at === -1) return "the slot is not in the returned JSX";
	// JSX comments are `{/* … */}` and would read as an open expression.
	const before = jsx.slice(0, at).replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
	for (const tag of FLOW) {
		const opened = (before.match(new RegExp(`<${tag}[\\s>]`, "g")) ?? []).length;
		const closed = (before.match(new RegExp(`</${tag}>`, "g")) ?? []).length;
		if (opened !== closed) return `the slot is inside <${tag}>`;
	}
	let depth = 0;
	for (const ch of before) depth += ch === "{" ? 1 : ch === "}" ? -1 : 0;
	return depth === 0 ? "" : "the slot is inside a {…} expression";
}

test("the ABORT slot is rendered in every state — nothing can take it out of the tree", () => {
	assert.equal(whyConditional(statusBodySource(cards)), "");
});

test("red check: the same predicate refuses a slot behind Show, behind &&, and a missing slot", () => {
	const slot = '<span class="shp-said" role="status" title={said()}>{said()}</span>';
	const wrap = (inner: string): string => `export function ShapingStatusBody() {\n\treturn (\n\t\t<>\n${inner}\n\t\t</>\n\t);\n}\n`;
	assert.equal(whyConditional(wrap(`<p>{/* a {comment} */}<b>{x()}</b>${slot}</p>`)), "", "the control: a plain slot passes");
	assert.match(whyConditional(wrap(`<Show when={said() !== ""}>${slot}</Show>`)), /inside <Show>/);
	assert.match(whyConditional(wrap(`<p>{said() !== "" && ${slot}}</p>`)), /inside a \{…\} expression/);
	assert.match(whyConditional(wrap(`<p>{said() ? ${slot} : null}</p>`)), /inside a \{…\} expression/);
	assert.match(whyConditional(wrap("<p />")), /not in the returned JSX/);
});

test("the slot sits in the Steps caption row, and shows its full text on hover", () => {
	const body = statusBodySource(cards);
	assert.match(
		body,
		/<p class="shp-active shp-steps-cap">(?:(?!<\/p>)[\s\S])*<span class="shp-said" role="status" title=\{said\(\)\}>\{said\(\)\}<\/span>\s*<\/p>/,
		"the slot must be the last item of the Steps caption row, with title={said()}",
	);
	assert.match(body, /const said = \(\): string => abortStateText\(svc\.abortState\(\)\);/, "one sentence, from the one function every surface uses");
});

/** The declarations of the one `.shp-said { … }` rule. */
function saidRule(sheet: string): string {
	const blocks = [...sheet.matchAll(/(?:^|\})\s*\.shp-said\s*\{([^}]*)\}/g)];
	assert.equal(blocks.length, 1, ".shp-said must be declared exactly once");
	return blocks[0]![1]!;
}

/** Why a `.shp-said` rule lets its text decide its box, or [] when it cannot. */
function textDecidesTheBox(rule: string): string[] {
	const want: Array<[string, RegExp]> = [
		["it takes the row's free space (flex: 1 1 auto)", /(^|[;\s])flex:\s*1\s+1\s+auto\s*;/],
		// The pair .shp-step-note documents: min-width: 0 removes the automatic
		// minimum, and only a declared width keeps a nowrap sentence's
		// min-content out of the card's width stop.
		["its own width is declared, so the text has no say in it (width: 0)", /(^|[;\s])width:\s*0\s*;/],
		["the text's min-content is not a floor (min-width: 0)", /(^|[;\s])min-width:\s*0\s*;/],
		["block size is declared in u (height)", /(^|[;\s])height:\s*calc\(4\.5 \* var\(--u\)\)\s*;/],
		["the declared height is also the floor (min-height)", /(^|[;\s])min-height:\s*calc\(4\.5 \* var\(--u\)\)\s*;/],
		["it is out of the row's baseline group, so empty and speaking align alike (align-self: center)", /(^|[;\s])align-self:\s*center\s*;/],
		["one line (white-space: nowrap)", /(^|[;\s])white-space:\s*nowrap\s*;/],
		["clipped (overflow: hidden)", /(^|[;\s])overflow:\s*hidden\s*;/],
		["ellipsised (text-overflow: ellipsis)", /(^|[;\s])text-overflow:\s*ellipsis\s*;/],
	];
	return want.filter(([, re]) => !re.test(rule)).map(([what]) => what);
}

test("the slot's box is a function of its row, never of its text", () => {
	assert.deepEqual(textDecidesTheBox(saidRule(css)), []);
});

test("the slot is shorter than the row it sits in, so it can never set the row's height", () => {
	const row = /\.shp-active\s*\{([^}]*)\}/.exec(css);
	assert.ok(row, ".shp-active must still declare the row");
	const rowMin = /min-height:\s*calc\(([\d.]+) \* var\(--u\)\)/.exec(row![1]!);
	const slot = /(^|[;\s])height:\s*calc\(([\d.]+) \* var\(--u\)\)/.exec(saidRule(css));
	assert.ok(rowMin && slot);
	assert.ok(Number(slot![2]) <= Number(rowMin![1]), `slot ${slot![2]}u must not exceed the row's declared ${rowMin![1]}u`);
});

test("red check: the box predicate refuses a slot sized by its text", () => {
	const good = saidRule(css);
	assert.deepEqual(textDecidesTheBox(good), [], "the control");
	assert.equal(textDecidesTheBox(good.replace(/flex:[^;]*;/, "flex: 0 0 auto;")).length, 1);
	assert.equal(textDecidesTheBox(good.replace(/(^|[;\s])width:[^;]*;/, "$1")).length, 1);
	assert.equal(textDecidesTheBox(good.replace(/white-space:[^;]*;/, "")).length, 1);
	assert.equal(textDecidesTheBox(good.replace(/(^|[;\s])height:[^;]*;/, "$1")).length, 1);
	assert.equal(textDecidesTheBox(good.replace(/align-self:[^;]*;/, "")).length, 1);
});

test("the ABORT sentence has no route into the mounted-on-demand message line", () => {
	// Two sources and no third: passing the abort sentence is a compile error
	// (tsc -b), and this pins the same fact where node:test can see it.
	assert.equal(statusMessageText.length, 2);
	assert.match(
		statusBodySource(cards),
		/const message = \(\): string => statusMessageText\(svc\.store\.error\(\), svc\.problem\(\)\);/,
		"the message line reads the results store and the last problem, and nothing about ABORT",
	);
});
