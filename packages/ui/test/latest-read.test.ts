/**
 * util/latestRead.ts: a held copy is the answer to the latest read begun, and
 * a read retired by a later read or by a forget stores nothing.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";

import { latestRead } from "../src/util/latestRead.ts";

const fresh = () => latestRead<string>(createSignal<Readonly<Record<number, string>>>({}));

test("positive control: the one read out stores its answer", () => {
	createRoot(dispose => {
		const reads = fresh();
		assert.equal(reads.get(0), undefined);
		const land = reads.begin(0);
		assert.equal(land("a"), true);
		assert.equal(reads.get(0), "a");
		dispose();
	});
});

test("an earlier read answering after a later one stores nothing", () => {
	createRoot(dispose => {
		const reads = fresh();
		const first = reads.begin(0);
		const second = reads.begin(0);
		assert.equal(second("new"), true);
		assert.equal(first("old"), false);
		assert.equal(reads.get(0), "new");
		dispose();
	});
});

test("a later read retires an earlier one before either has answered", () => {
	createRoot(dispose => {
		const reads = fresh();
		const first = reads.begin(0);
		reads.begin(0);
		assert.equal(first("old"), false);
		assert.equal(reads.get(0), undefined);
		dispose();
	});
});

test("keys are independent", () => {
	createRoot(dispose => {
		const reads = fresh();
		const zero = reads.begin(0);
		const one = reads.begin(1);
		assert.equal(zero("a"), true);
		assert.equal(one("b"), true);
		assert.equal(reads.get(0), "a");
		assert.equal(reads.get(1), "b");
		dispose();
	});
});

test("forget empties one key, retires its reads, and leaves the others", () => {
	createRoot(dispose => {
		const reads = fresh();
		reads.begin(0)("a");
		reads.begin(1)("b");
		const out = reads.begin(0);
		const other = reads.begin(1);
		reads.forget(0);
		assert.equal(reads.get(0), undefined);
		assert.equal(out("late"), false);
		assert.equal(reads.get(0), undefined);
		assert.equal(other("b2"), true, "a read of another key is still current");
		assert.equal(reads.get(1), "b2");
		dispose();
	});
});

test("forgetAll retires every read, and the first read begun afterwards cannot revive one", () => {
	createRoot(dispose => {
		const reads = fresh();
		const old = reads.begin(0);
		reads.forgetAll();
		// A table that counted per key from 1 again would hand this read the
		// old one's ticket, and the old answer would then land.
		const next = reads.begin(0);
		assert.equal(old("old machine"), false);
		assert.equal(reads.get(0), undefined);
		assert.equal(next("new machine"), true);
		assert.equal(reads.get(0), "new machine");
		dispose();
	});
});
