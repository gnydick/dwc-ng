/**
 * Is a reserved slot on the Shaping status card rendered in EVERY state?
 *
 * Written for the two slots that card had (#272's ABORT sentence, and #258's
 * shaping-off warning until #286 removed it), so "always in the tree" is one predicate rather than
 * one per slot. `ShapingCards.tsx` is JSX and node:test cannot mount it, so
 * this reads the source text.
 */
import assert from "node:assert/strict";

/** The source of `ShapingStatusBody`, up to the next exported function. */
export function statusBodySource(source: string): string {
	const start = source.indexOf("export function ShapingStatusBody");
	assert.notEqual(start, -1, "ShapingStatusBody must still exist under this name");
	const next = source.indexOf("export function", start + 1);
	return next === -1 ? source.slice(start) : source.slice(start, next);
}

/** Solid's control-flow components: anything that can take a child out of the tree. */
const FLOW = ["Show", "For", "Index", "Switch", "Match", "Suspense", "ErrorBoundary", "Dynamic"];

/**
 * Why the slot is not unconditionally rendered, or "" when it is.
 *
 * Unconditional means: it is in the component's returned JSX, no control-flow
 * component is open around it, and it is not inside a `{…}` expression (which
 * is where `cond && <span/>` and a ternary would have to live).
 */
export function whyConditional(body: string, slot: RegExp): string {
	// The component's own return opens a fragment; the `return (` of a row
	// callback further down does not.
	const ret = /return \(\r?\n\t\t<>/.exec(body);
	if (ret === null) return "the component's fragment return was not found";
	const jsx = body.slice(ret.index);
	const at = jsx.search(slot);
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
