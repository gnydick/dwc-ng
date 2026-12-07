// util/jsonMerge.ts — "apply my edits to their document". The expectations
// below are worked by hand from the rule, never copied out of a run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, jsonEqual } from "../src/util/jsonMerge.ts";

test("jsonEqual compares by value, key order aside, and tells null from absent", () => {
	assert.equal(jsonEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 }), true);
	assert.equal(jsonEqual([1, 2], [2, 1]), false);
	assert.equal(jsonEqual({ a: null }, {}), false);
	assert.equal(jsonEqual(null, undefined), false);
	assert.equal(jsonEqual({ a: 1 }, { a: 1, b: 2 }), false);
});

test("no edits: the result is their document", () => {
	const base = { a: 1, n: { x: 1 } };
	const theirs = { a: 2, n: { x: 1, y: 2 }, added: true };
	assert.deepEqual(applyEdits(base, structuredClone(base), theirs), theirs);
});

test("a key never in the base and not in ours is kept from theirs", () => {
	assert.deepEqual(applyEdits({}, { mine: 1 }, { theirs: { deep: 1 } }), { mine: 1, theirs: { deep: 1 } });
});

test("a key in the base that ours no longer has is removed", () => {
	assert.deepEqual(applyEdits({ a: 1, n: { x: 1, y: 2 } }, { n: { y: 2 } }, { a: 1, n: { x: 1, y: 2 }, z: 9 }), { n: { y: 2 }, z: 9 });
});

test("an emptied object is removed, not written as {}", () => {
	assert.deepEqual(applyEdits({ n: { x: 1 } }, {}, { n: { x: 1 }, keep: 1 }), { keep: 1 });
});

test("ours removed it, theirs changed it: their change is kept", () => {
	assert.deepEqual(applyEdits({ a: 1, n: { x: 1, y: 1 } }, {}, { a: 2, n: { x: 1, y: 5 } }), { a: 2, n: { y: 5 } });
});

test("theirs removed a key ours did not change: it stays removed", () => {
	assert.deepEqual(applyEdits({ a: 1, n: { x: 1 } }, { a: 1, n: { x: 1 } }, {}), {});
});

test("theirs removed an object, ours changed one leaf of it: only that leaf is written", () => {
	assert.deepEqual(applyEdits({ n: { x: 1, y: 1 } }, { n: { x: 1, y: 7 } }, {}), { n: { y: 7 } });
});

test("both changed the same leaf: ours is written", () => {
	assert.deepEqual(applyEdits({ a: 1 }, { a: 2 }, { a: 3 }), { a: 2 });
});

test("an array is one value: replaced whole, never merged by index", () => {
	assert.deepEqual(applyEdits({ l: [1, 2] }, { l: [1, 2] }, { l: [3] }), { l: [3] });
	assert.deepEqual(applyEdits({ l: [1, 2] }, { l: [1] }, { l: [1, 2, 3] }), { l: [1] });
});

test("null is a value: writing a tombstone is an edit, and it wins", () => {
	assert.deepEqual(applyEdits({ c: { x: 1 } }, { c: null }, { c: { x: 1 } }), { c: null });
});

test("prototype-reaching keys in parsed input never reach the result", () => {
	const theirs = JSON.parse('{"__proto__":{"polluted":true},"ok":1}') as Record<string, unknown>;
	const out = applyEdits({}, {}, theirs);
	assert.deepEqual(Object.keys(out), ["ok"]);
	assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test("the inputs are not modified and the result shares no object with them", () => {
	const ours = { n: { x: 1 } };
	const theirs = { n: { y: { z: 1 } } };
	const out = applyEdits({}, ours, theirs) as { n: { y: { z: number } } };
	out.n.y.z = 99;
	assert.deepEqual(theirs, { n: { y: { z: 1 } } });
	assert.deepEqual(ours, { n: { x: 1 } });
});

// --- options: one-value records, and theirs "as understood" ---------------------

const rectIsOne = (path: readonly string[]): boolean => path.length === 2 && path[0] === "rects";

test("a one-value record is never walked: ours whole when we changed it", () => {
	const base = { rects: { a: { x: 1, y: 1 } } };
	const ours = { rects: { a: { x: 2, y: 1 } } };
	const theirs = { rects: { a: { x: 1, y: 9, z: 3 } } };
	assert.deepEqual(applyEdits(base, ours, theirs, { oneValue: rectIsOne }), { rects: { a: { x: 2, y: 1 } } });
	// Control: without the option the same inputs mix field by field.
	assert.deepEqual(applyEdits(base, ours, theirs), { rects: { a: { x: 2, y: 9, z: 3 } } });
});

test("a one-value record we did not change is theirs whole", () => {
	const base = { rects: { a: { x: 1, y: 1 } } };
	assert.deepEqual(
		applyEdits(base, structuredClone(base), { rects: { a: { x: 1, y: 9, z: 3 } } }, { oneValue: rectIsOne }),
		{ rects: { a: { x: 1, y: 9, z: 3 } } },
	);
});

test("theirs is compared as understood and written as it is", () => {
	// `understood` is what our reader makes of `theirs`: it drops `extra` and
	// the unreadable `odd`. Decisions use it; the output uses the real thing.
	const theirs = { a: 1, extra: { deep: true }, n: { x: 1, more: [1] }, odd: 42 };
	const understood = { a: 1, n: { x: 1 } };
	const base = { a: 1, n: { x: 1 }, odd: "was text" };
	// No edits: their document, untouched — including what we cannot read.
	assert.deepEqual(applyEdits(base, structuredClone(base), theirs, { understood }), theirs);
	// We removed `a` and `n.x`: both go; what we never understood stays.
	assert.deepEqual(applyEdits(base, { odd: "was text" }, theirs, { understood }), { extra: { deep: true }, n: { more: [1] }, odd: 42 });
});

test("a one-value record we removed is removed even when theirs carries fields we cannot read", () => {
	const base = { rects: { a: { x: 1 } } };
	const theirs = { rects: { a: { x: 1, tint: "amber" } } };
	const understood = { rects: { a: { x: 1 } } };
	assert.deepEqual(applyEdits(base, {}, theirs, { understood, oneValue: rectIsOne }), {});
});

test("ours is compared as understood too: a difference the reader cannot see is not an edit", () => {
	// Our copy holds `turn`, which the reader drops. The base has been through
	// the reader. Unread, `ours.a` would look changed and overwrite their move.
	const base = { rects: { a: { x: 1 } } };
	const ours = { rects: { a: { x: 1, turn: "v" } } };
	const oursUnderstood = { rects: { a: { x: 1 } } };
	const theirs = { rects: { a: { x: 5 } } };
	assert.deepEqual(applyEdits(base, ours, theirs, { oursUnderstood, oneValue: rectIsOne }), theirs);
	// Control: without the option the same inputs write ours.
	assert.deepEqual(applyEdits(base, ours, theirs, { oneValue: rectIsOne }), ours);
	// And a change the reader CAN see is still written, whole and as it is.
	const moved = { rects: { a: { x: 2, turn: "v" } } };
	assert.deepEqual(applyEdits(base, moved, theirs, { oursUnderstood: { rects: { a: { x: 2 } } }, oneValue: rectIsOne }), moved);
});
