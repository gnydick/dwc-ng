/**
 * The liveness verdict (invariant `connector/dsf-liveness-needs-unanswered-ping`,
 * declared in src/liveness.ts).
 *
 * Rule: a socket is called dead only with an `UnansweredPing` in hand, and the
 * one thing that makes one is `PingWatch.tick` — which makes it only when a
 * PING has gone unanswered for a full interval AND nothing has been heard for
 * longer than the deadline. Silence on its own makes nothing.
 *
 * Every expectation below is arithmetic on the stated interval (2000 ms, so a
 * deadline of 2 x 2000 + 1000 = 5000 ms), never a number read off a run.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { PingWatch, type UnansweredPing } from "../src/liveness.ts";

const INTERVAL = 2000;
const DEADLINE = 2 * INTERVAL + 1000;

test("the deadline is two intervals and a second, and it is the watch that says so", () => {
	assert.equal(new PingWatch(INTERVAL).deadlineMs, DEADLINE);
	assert.equal(new PingWatch(40).deadlineMs, 1080);
});

test("control — timers on time and nothing ever heard: dead on the first tick past the deadline", () => {
	const watch = new PingWatch(INTERVAL);
	const lastSeen = 0;
	assert.equal(watch.tick(2000, lastSeen), null, "first tick only asks");
	assert.equal(watch.tick(4000, lastSeen), null, "4000 ms of silence is inside the deadline");
	const proof = watch.tick(6000, lastSeen);
	assert.notEqual(proof, null, "6000 ms of silence with a PING unanswered since 2000");
	assert.equal(proof!.deadlineMs, DEADLINE);
});

test("silence alone is not a verdict: a tick that arrives a minute late on a healthy socket makes no proof", () => {
	const watch = new PingWatch(INTERVAL);
	assert.equal(watch.tick(2000, 0), null);
	// The board answered that PING at once …
	const answeredAt = 2005;
	// … and then this timer was held back for a minute. Nothing was asked in
	// between, so nothing went unanswered: 60 s of silence, and no proof.
	assert.equal(watch.tick(62_000, answeredAt), null);
	// The PING asked at 62 000 is answered too; the next tick is clean.
	assert.equal(watch.tick(64_000, 62_010), null);
});

test("a late timer still catches a socket that really is dead", () => {
	const watch = new PingWatch(INTERVAL);
	assert.equal(watch.tick(2000, 0), null);
	// A minute late, and the PING from 2000 was never answered.
	assert.notEqual(watch.tick(62_000, 0), null);
});

test("an unanswered PING is not enough inside the deadline, and a frame at the same instant as the PING answers it", () => {
	const watch = new PingWatch(INTERVAL);
	assert.equal(watch.tick(2000, 1999), null);
	// Unanswered for a full interval, but only 2001 ms of silence.
	assert.equal(watch.tick(4000, 1999), null);
	// A frame stamped exactly when the PING was asked counts as its answer.
	const other = new PingWatch(INTERVAL);
	assert.equal(other.tick(2000, 0), null);
	assert.equal(other.tick(8000, 2000), null);
});

test("red check: the expiry route does not accept a verdict nobody proved", () => {
	const expired: UnansweredPing[] = [];
	const expire = (proof: UnansweredPing): void => void expired.push(proof);
	// The shape the old code had: silence past the deadline, and straight to
	// the verdict. It must not compile — tsc fails on this directive the day
	// the line below becomes legal, so the brand cannot be dropped quietly.
	// @ts-expect-error a hand-built object is not an UnansweredPing
	expire({ deadlineMs: DEADLINE });
	// What the directive guards is a compile-time fact; at run time the call
	// above is an ordinary one, so say what this test can and cannot see.
	assert.equal(expired.length, 1, "the plant ran — only the compiler rejects it");
});
