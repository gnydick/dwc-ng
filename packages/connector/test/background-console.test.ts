import { test } from "node:test";
import assert from "node:assert/strict";
import { createMockServer, type MockServer } from "../../mock-duet/src/server.ts";
import { PollConnector } from "../src/PollConnector.ts";
import { DsfConnector } from "../src/DsfConnector.ts";
import { releaseSessionWhileHidden, type PageLifecycleHost } from "../src/pageSession.ts";
import type { SessionOwner } from "../src/types.ts";
import { createVirtualClock } from "./virtualClock.ts";

/**
 * GIT_232: the console must still hold what the printer said while the tab
 * was in the background.
 *
 * End to end on purpose: a real connector, the real page-lifecycle handler
 * App.tsx installs (`releaseSessionWhileHidden`), and an in-process mock-duet
 * whose reply delivery models the board's — rr_ replies are buffered per LIVE
 * session, DSF messages are pushed to OPEN sockets. Only the page is fake: a
 * host whose visibility the test moves.
 *
 * Each transport runs the same script twice. The run where the tab stays
 * visible is the positive control: it proves the observer can see the reply,
 * so the hidden run's failure is about the tab being hidden and nothing else.
 */

const T = { timeout: 15_000 };
const WHILE_AWAY = "said while the tab was in the background";

interface FakePage extends PageLifecycleHost {
	/** What a real page has and the handler must not act on. */
	readonly document: PageLifecycleHost & { readonly visibilityState: string };
	setVisibility(state: "visible" | "hidden"): void;
}

/** A page whose only behaviour is a visibility state and its change event. */
function createFakePage(): FakePage {
	let visibility = "visible";
	const listeners = new Map<string, Set<() => void>>();
	const add = (type: string, fn: () => void): void => {
		if (!listeners.has(type)) listeners.set(type, new Set());
		listeners.get(type)!.add(fn);
	};
	const remove = (type: string, fn: () => void): void => { listeners.get(type)?.delete(fn); };
	return {
		addEventListener: add,
		removeEventListener: remove,
		document: {
			get visibilityState() { return visibility; },
			addEventListener: add,
			removeEventListener: remove,
		},
		setVisibility(state) {
			visibility = state;
			for (const fn of [...(listeners.get("visibilitychange") ?? [])]) fn();
		},
	};
}

async function until(cond: () => boolean, label: string, ms = 5000): Promise<void> {
	const start = Date.now();
	while (!cond()) {
		if (Date.now() - start > ms) throw new Error(`timed out after ${ms} ms: ${label}`);
		await new Promise(resolve => setTimeout(resolve, 10));
	}
}

/**
 * Give the page-lifecycle handler time to do whatever it is going to do about
 * a visibility change. Returns early if it disconnected — the fault this file
 * exists for, which completed in well under this bound when it was present —
 * and otherwise waits the bound out: "it did nothing" has no event to wait on.
 */
async function handlerHadItsChance(connector: SessionOwner): Promise<void> {
	const start = Date.now();
	while (connector.status !== "disconnected" && Date.now() - start < 250) {
		await new Promise(resolve => setTimeout(resolve, 10));
	}
}

interface Subject {
	mock: MockServer;
	connector: SessionOwner;
	/** Every onReply text, in order — what the console store is fed. */
	replies: string[];
	/** Let the transport pick up whatever the board has for it right now. */
	collect(): Promise<void>;
}

async function startPoll(): Promise<Subject> {
	const mock = createMockServer({ tickMs: 0 });
	const port = await mock.listen(0);
	const replies: string[] = [];
	const connector = new PollConnector({
		baseUrl: `http://127.0.0.1:${port}`,
		autoPoll: false,
		requestTimeoutMs: 2000,
		events: { onReply: text => replies.push(text) },
	});
	return { mock, connector, replies, collect: () => connector.pollOnce() };
}

async function startDsf(): Promise<Subject> {
	const mock = createMockServer({ dsf: true, tickMs: 0 });
	const port = await mock.listen(0);
	const replies: string[] = [];
	const connector = new DsfConnector({
		baseUrl: `http://127.0.0.1:${port}`,
		clock: createVirtualClock(),
		requestTimeoutMs: 2000,
		events: { onReply: text => replies.push(text) },
	});
	// Push transport: nothing to ask for, only a frame in flight to wait out.
	const collect = async (): Promise<void> => {
		await new Promise(resolve => setTimeout(resolve, 100));
	};
	return { mock, connector, replies, collect };
}

/**
 * The operator's sequence: the page is up, the tab goes to the background (or
 * not), the printer says something, the operator looks at the console.
 */
async function consoleAfterPrinterSpoke(start: () => Promise<Subject>, tab: "stays visible" | "goes to the background"): Promise<string[]> {
	const s = await start();
	const page = createFakePage();
	const stop = releaseSessionWhileHidden(s.connector, page);
	try {
		await s.connector.connect();

		if (tab === "goes to the background") {
			page.setVisibility("hidden");
			await handlerHadItsChance(s.connector);
		}

		s.mock.machine.emitReply(WHILE_AWAY);

		if (tab === "goes to the background") {
			page.setVisibility("visible");
			await until(() => s.connector.status === "connected", "connected once the tab is shown again");
		}
		await s.collect();
		return [...s.replies];
	} finally {
		stop();
		await s.connector.disconnect().catch(() => undefined);
		await s.mock.close().catch(() => undefined);
	}
}

for (const [name, start] of [["rr_ (PollConnector)", startPoll], ["DSF (DsfConnector)", startDsf]] as const) {
	test(`${name}: control — a printer reply reaches the console while the tab stays visible`, T, async () => {
		assert.deepEqual(await consoleAfterPrinterSpoke(start, "stays visible"), [WHILE_AWAY]);
	});

	test(`${name}: a printer reply sent while the tab is in the background is in the console when the operator returns`, T, async () => {
		assert.deepEqual(await consoleAfterPrinterSpoke(start, "goes to the background"), [WHILE_AWAY]);
	});
}

/**
 * rr_ only: the same promise, with the session HELD but the poll running late.
 *
 * A hidden tab's timers are clamped by the browser — to a second, and after
 * some minutes to once a minute. The board's limits do not move with them:
 *  - a session nobody touches for `sessionTimeout` is culled (the board states
 *    it in the rr_connect answer; the reference client defaults it to 8000 ms,
 *    reference/connectors/src/PollConnector.ts:86), and
 *  - a reply is buffered per connected client, so it goes with the session
 *    (.claude/skills/duet-http-api/standalone-OpenAPI.yaml, /rr_reply).
 * So one poll gap longer than the session timeout loses whatever the printer
 * said inside the gap: the late poll is refused, the connector takes a new
 * session, and the new session's buffer is empty.
 *
 * The mock's session clock is wall time and out of this package's reach, so
 * the gap is a real wait against a deliberately short session timeout; the
 * connector's own timer is virtual and is fired by hand, late.
 */
const SESSION_TIMEOUT_MS = 120;

async function consoleAfterALatePoll(gapMs: number): Promise<string[]> {
	const mock = createMockServer({ tickMs: 0, sessionTimeout: SESSION_TIMEOUT_MS });
	const port = await mock.listen(0);
	const replies: string[] = [];
	const clock = createVirtualClock();
	const connector = new PollConnector({
		baseUrl: `http://127.0.0.1:${port}`,
		clock,
		pollIntervalMs: 500,
		requestTimeoutMs: 2000,
		events: { onReply: text => replies.push(text) },
	});
	try {
		await connector.connect();
		mock.machine.emitReply(WHILE_AWAY);
		// The browser sits on the poll timer for this long before firing it.
		await new Promise(resolve => setTimeout(resolve, gapMs));
		// Then the timer fires, and later ones after it: enough for the late
		// poll, whatever recovery it sets off, and a poll on the far side.
		for (let i = 0; i < 6; i++) await clock.advance(500);
		await until(() => connector.status === "connected", "connected after the late poll");
		return [...replies];
	} finally {
		await connector.disconnect().catch(() => undefined);
		await mock.close().catch(() => undefined);
	}
}

test("rr_ (PollConnector): control — a reply waits for a poll that is late but inside the session timeout", T, async () => {
	assert.deepEqual(await consoleAfterALatePoll(SESSION_TIMEOUT_MS / 4), [WHILE_AWAY]);
});

// RED, and accepted as a known limit (Gabe, 2026-12-07, #232 "Console stops
// collecting printer replies while the tab is in the background"). The board
// culls the session and the reply with it, and every cure is a way of reaching
// the board more often than a hidden tab's timers allow. The ruling was to
// measure first and accept the case if no gap passed the 8 s session timeout.
// Measured: headed Edge, tab hidden 752 s, 753 rr_ requests, max gap 1484 ms,
// no session cull. So it does not happen on desktop; it stays reachable where
// a browser freezes the page outright (some phones). `todo` keeps the case
// running and reported without failing the suite, as the record of the limit.
test("rr_ (PollConnector): a reply is still in the console when the hidden tab's poll runs later than the board's session timeout", { ...T, todo: "#232 accepted limit (Gabe, 2026-12-07): a poll gap past the board's 8 s session timeout loses unread replies; measured max gap 1484 ms over 752 s hidden in desktop Edge, so not reachable there" }, async () => {
	assert.deepEqual(await consoleAfterALatePoll(SESSION_TIMEOUT_MS * 3), [WHILE_AWAY]);
});

/**
 * DSF only: the socket's liveness check, with its own timer running late.
 *
 * The check runs on an interval and asks "how long since the last frame". A
 * hidden tab's interval fires late, so a long silence can be the TIMER's — the
 * board answered the last PING at once and was never asked again. Judging the
 * socket dead on that tears down a healthy connection, and what the printer
 * says before the new socket is up reaches no socket at all.
 *
 * Late timers are modelled as time that passes with no timer firing: `stall`
 * moves the connector's `now` forward and leaves every timer where it was.
 */
const PING_MS = 50;

async function dsfConsoleAfterItsTimerStalled(stallMs: number, link: "healthy" | "silently dead"): Promise<{ replies: string[]; statuses: string[] }> {
	const mock = createMockServer({ dsf: true, tickMs: 0 });
	const rawSockets: Array<{ pause(): void }> = [];
	mock.server.on("upgrade", (_req, socket) => { rawSockets.push(socket); });
	const port = await mock.listen(0);
	const replies: string[] = [];
	const statuses: string[] = [];
	const inner = createVirtualClock();
	let stalled = 0;
	const connector = new DsfConnector({
		baseUrl: `http://127.0.0.1:${port}`,
		clock: { ...inner, now: () => inner.now() + stalled },
		pingIntervalMs: PING_MS,
		reconnectDelayMs: 25,
		requestTimeoutMs: 2000,
		events: { onReply: text => replies.push(text), onStatusChange: status => statuses.push(status) },
	});
	try {
		await connector.connect();
		statuses.length = 0;
		// Firewalled: the server stops reading, so no PONG will come back.
		if (link === "silently dead") rawSockets[0]!.pause();
		// One on-time tick: a PING goes out (and, on a healthy link, its PONG
		// comes back).
		await inner.advance(PING_MS);
		await new Promise(resolve => setTimeout(resolve, 50));
		// The browser sits on the interval, then fires it once, late.
		stalled += stallMs;
		await inner.advance(PING_MS);
		await new Promise(resolve => setTimeout(resolve, 50));

		if (link === "healthy") mock.machine.emitReply(WHILE_AWAY);
		// Whatever recovery the late tick set off gets to finish.
		for (let i = 0; i < 4; i++) await inner.advance(PING_MS);
		await new Promise(resolve => setTimeout(resolve, 100));
		return { replies: [...replies], statuses: [...statuses] };
	} finally {
		await connector.disconnect().catch(() => undefined);
		await mock.close().catch(() => undefined);
	}
}

test("DSF (DsfConnector): control — with its timer on time, the socket stays up and the reply arrives", T, async () => {
	assert.deepEqual(await dsfConsoleAfterItsTimerStalled(0, "healthy"), { replies: [WHILE_AWAY], statuses: [] });
});

test("DSF (DsfConnector): a hidden tab's late liveness timer does not drop a healthy socket, and the reply arrives", T, async () => {
	// 60 s: what a long-hidden tab's timers are clamped to; far past the
	// liveness deadline (2 x ping + 1 s).
	assert.deepEqual(await dsfConsoleAfterItsTimerStalled(60_000, "healthy"), { replies: [WHILE_AWAY], statuses: [] });
});

test("DSF (DsfConnector): a late liveness timer still catches a socket that really is dead", T, async () => {
	const { statuses } = await dsfConsoleAfterItsTimerStalled(60_000, "silently dead");
	assert.equal(statuses[0], "reconnecting", "an unanswered PING is evidence; the socket is replaced");
});
