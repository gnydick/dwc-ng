/**
 * util/epoch.ts — a write started before an advance lands nowhere.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "solid-js";
import { Epoch, Lease, leasedSignal, Session, Superseded } from "../src/util/epoch.ts";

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

/* ------------------------------------------------------------------ commit */

/** A promise the test settles by hand. */
function gate<T>(): { readonly wait: Promise<T>; readonly open: (value: T) => void; readonly fail: (why: string) => void } {
	let open!: (value: T) => void;
	let fail!: (why: string) => void;
	const wait = new Promise<T>((resolve, reject) => { open = resolve; fail = why => reject(new Error(why)); });
	return { wait, open, fail };
}

test("commit: superseded during prepare, nothing is changed and nothing is said", async () => {
	const epoch = new Epoch();
	const steps: string[] = [];
	const before = gate<string>();
	const done = epoch.commit({
		prepare: async () => { steps.push("prepare"); return before.wait; },
		effect: async () => { steps.push("effect"); },
		record: async () => { steps.push("record"); },
		screen: () => { steps.push("screen"); },
	});
	epoch.advance();
	before.open("ready");
	await done;
	assert.deepEqual(steps, ["prepare"]);
});

test("commit: superseded during the effect, the effect is still recorded — and the screen's lease is dead", async () => {
	const epoch = new Epoch();
	const steps: string[] = [];
	const onTheWire = gate<string>();
	let live: boolean | null = null;
	const done = epoch.commit({
		prepare: () => "prepared",
		effect: async prepared => { steps.push(`effect(${prepared})`); return onTheWire.wait; },
		record: async (effect, prepared) => { steps.push(`record(${effect}, ${prepared})`); },
		screen: (lease, outcome) => { live = lease.live; steps.push(outcome.ok ? "screen ok" : "screen failed"); },
	});
	await Promise.resolve();
	epoch.advance();
	onTheWire.open("accepted");
	await done;
	assert.deepEqual(steps, ["effect(prepared)", "record(accepted, prepared)", "screen ok"]);
	assert.equal(live, false, "what the screen part writes through this lease reaches nothing");
});

test("positive control: a commit nothing superseded runs every part with a live lease", async () => {
	const epoch = new Epoch();
	let live: boolean | null = null;
	const steps: string[] = [];
	await epoch.commit({
		prepare: () => 1,
		effect: async n => { steps.push("effect"); return n + 1; },
		record: async () => { steps.push("record"); },
		screen: (lease, outcome) => { live = lease.live; steps.push(outcome.ok ? `ok ${outcome.effect}` : "failed"); },
	});
	assert.deepEqual(steps, ["effect", "record", "ok 2"]);
	assert.equal(live, true);
});

test("commit: an effect that fails is not recorded, is handed to the screen part, and never rejects", async () => {
	const epoch = new Epoch();
	const steps: string[] = [];
	await epoch.commit({
		prepare: () => undefined,
		effect: async () => { throw new Error("HTTP 503"); },
		record: async () => { steps.push("record"); },
		screen: (_lease, outcome) => { steps.push(outcome.ok ? "ok" : `failed: ${(outcome.error as Error).message}`); },
	});
	assert.deepEqual(steps, ["failed: HTTP 503"]);
});

test("commit: a prepare that fails while live is reported; one that fails after being superseded is not", async () => {
	const epoch = new Epoch();
	const said: string[] = [];
	const flow = (wait: Promise<void>) => epoch.commit({
		prepare: () => wait,
		effect: async () => { said.push("effect"); },
		screen: (_lease, outcome) => { said.push(outcome.ok ? "ok" : "failed"); },
	});
	await flow(Promise.reject(new Error("unreadable")));
	assert.deepEqual(said, ["failed"]);
	const late = gate<void>();
	const done = flow(late.wait);
	epoch.advance();
	late.fail("unreadable");
	await done;
	assert.deepEqual(said, ["failed"], "nothing more");
});

test("commit runs prepare synchronously, so a `working` state is on screen before the caller's next line", () => {
	const epoch = new Epoch();
	let prepared = false;
	void epoch.commit({ prepare: () => { prepared = true; }, effect: async () => undefined, screen: () => undefined });
	assert.equal(prepared, true);
});

/* ------------------------------------------------------------- a session */

test("a restart puts every session signal back to how it began, and supersedes what was in flight", () => {
	createRoot(dispose => {
		const session = new Session();
		const [count, setCount] = session.signal(0);
		const [name, setName] = session.signal<string | null>(null);
		const before = session.epoch.lease();
		setCount(before, 7);
		setName(before, "ring");
		assert.deepEqual([count(), name()], [7, "ring"], "positive control: the state was really changed");

		session.restart();

		assert.deepEqual([count(), name()], [0, null]);
		assert.equal(before.live, false);
		assert.equal(setCount(before, 9), false, "a write from before the restart lands nowhere");
		assert.equal(count(), 0);
		assert.equal(setCount(session.epoch.lease(), 3), true, "and the new session is writable");
		dispose();
	});
});

test("a restart runs what `held` state gave it, and leaves `kept` state alone", () => {
	createRoot(dispose => {
		const session = new Session();
		const cache = new Map<string, number>([["a", 1]]);
		session.held(() => { cache.clear(); });
		const [revision, setRevision] = session.kept(0);
		setRevision(4);

		session.restart();

		assert.equal(cache.size, 0);
		assert.equal(revision(), 4, "kept is the declared exception");
		dispose();
	});
});

test("every restart is a new generation, and none of them is zero", () => {
	createRoot(dispose => {
		const session = new Session();
		const seen = [session.generation()];
		session.restart();
		seen.push(session.generation());
		session.restart();
		seen.push(session.generation());
		assert.equal(new Set(seen).size, 3);
		assert.ok(seen.every(n => n > 0), "a keyed mount treats zero as nothing to show");
		dispose();
	});
});
