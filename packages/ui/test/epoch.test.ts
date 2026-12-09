/**
 * util/epoch.ts — a write started before an advance lands nowhere.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";
import { Epoch, Lease, leasedSignal, Superseded } from "../src/util/epoch.ts";

test("a lease is live until its epoch advances, and never again after", () => {
	const epoch = new Epoch();
	const first = epoch.lease();
	assert.equal(first.live, true);
	const second = epoch.advance();
	assert.equal(first.live, false);
	assert.equal(second.live, true);
	epoch.advance();
	assert.equal(first.live, false, "a dead lease does not come back when the count moves on");
	assert.equal(second.live, false);
});

test("a child's leases are superseded by the child AND by the parent; the parent's are not superseded by the child", () => {
	const screen = new Epoch();
	const runs = screen.child();
	const outer = screen.lease();
	const run1 = runs.lease();

	const run2 = runs.advance();
	assert.equal(run1.live, false);
	assert.equal(outer.live, true, "a new run does not supersede the screen's own work");

	screen.advance();
	assert.equal(run2.live, false, "a reset supersedes the run");
	assert.equal(outer.live, false);
	assert.equal(runs.lease().live, true, "and a lease taken after it is good");
});

test("a leased signal ignores a write through a dead lease and says so", () => {
	createRoot(dispose => {
		const epoch = new Epoch();
		const [value, setValue] = leasedSignal("start");
		const old = epoch.lease();
		assert.equal(setValue(old, "first"), true);
		const fresh = epoch.advance();
		assert.equal(setValue(old, "late"), false);
		assert.equal(value(), "first");
		assert.equal(setValue(fresh, "second"), true);
		assert.equal(value(), "second");
		dispose();
	});
});

test("a leased signal stores a function as a value, not as an updater", () => {
	createRoot(dispose => {
		const epoch = new Epoch();
		const fn = (): number => 7;
		const [value, setValue] = leasedSignal<() => number>(() => 0);
		setValue(epoch.lease(), fn);
		assert.equal(value(), fn);
		dispose();
	});
});

test("hold passes a value through while live, and ends the flow once superseded", async () => {
	const epoch = new Epoch();
	const lease = epoch.lease();
	assert.equal(await lease.hold(Promise.resolve(3)), 3);
	let release!: (n: number) => void;
	const pending = lease.hold(new Promise<number>(resolve => { release = resolve; }));
	epoch.advance();
	release(4);
	await assert.rejects(pending, Superseded);
});

test("hold reports a failure while live, and swallows it into Superseded once nobody is waiting", async () => {
	const epoch = new Epoch();
	const lease = epoch.lease();
	await assert.rejects(lease.hold(Promise.reject(new Error("HTTP 503"))), /HTTP 503/);
	let fail!: (err: Error) => void;
	const pending = lease.hold(new Promise<number>((_resolve, reject) => { fail = reject; }));
	epoch.advance();
	fail(new Error("HTTP 503"));
	await assert.rejects(pending, Superseded);
});

test("task runs a flow under one lease, never rejects with Superseded, and still rejects with a real error", async () => {
	const epoch = new Epoch();
	const steps: string[] = [];
	let release!: () => void;
	const flow = epoch.task(async lease => {
		steps.push("before");
		await lease.hold(new Promise<void>(resolve => { release = resolve; }));
		steps.push("after");
	});
	epoch.advance();
	release();
	await flow;
	assert.deepEqual(steps, ["before"], "nothing after the step that was superseded");
	await assert.rejects(epoch.task(async () => { throw new Error("a bug"); }), /a bug/);
});

test("a lease cannot be made except by an epoch", () => {
	// The constructor is private to the compiler; at run time the class still
	// refuses to be useful without the liveness an epoch gives it.
	assert.throws(() => (new (Lease as unknown as new () => Lease)()).live);
});
