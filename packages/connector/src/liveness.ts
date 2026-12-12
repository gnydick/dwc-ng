/**
 * The liveness verdict for a push socket: when it may be called dead.
 *
 * Silence alone is not the verdict (GIT_232). The liveness timer is the only
 * thing that ASKS the socket to speak, and a tab in the background has its
 * timers held back by the browser — to a second, later to a minute. A gap
 * since the last frame can therefore be the timer's own lateness: the board
 * answered the last PING at once and was not asked again. So expiry also needs
 * a PING that has gone unanswered for a full interval. With timers on time
 * that changes nothing — the tick past the deadline always has such a PING
 * behind it, because the deadline is longer than two intervals — and with
 * timers late it is the difference between dropping a healthy socket once a
 * minute, losing whatever the printer said before the next one was up, and
 * not.
 *
 * Pure: it is handed the time and never reads a clock, so it owns no timer and
 * the clock fence has nothing to say about it.
 *
 * @invariant dsf-liveness-needs-unanswered-ping
 * @rung 7  sole-constructor type. The liveness timer in DsfConnector is handed
 *          one way to end its socket, and that way takes an `UnansweredPing`.
 *          The brand is declared in this module and not exported, and
 *          `PingWatch.tick` is the only thing that mints one — after checking
 *          that a PING has waited a full interval for an answer and that
 *          nothing has been heard for longer than the deadline. So "dead, on
 *          silence alone" is not an expression the timer can write: there is
 *          no value to pass. test/liveness.test.ts holds a hand-built object
 *          under a ts-expect-error directive, so dropping the brand fails the
 *          typecheck — which runs at push to main (tools/tier-merge.mjs), not
 *          at commit. What the type does not cover, by design: a socket that
 *          closes, errors or sends an unparseable frame still dies through the
 *          general route, with no PING — those are not verdicts about silence.
 * @why a liveness check that reads its own late timer as the board's silence
 *      tears down the one channel DSF replies arrive on, and DSF keeps no
 *      history for the socket that replaces it.
 */

declare const UNANSWERED: unique symbol;

/**
 * Proof that the socket was asked and did not answer: a PING unanswered for a
 * full interval, and no frame of any kind for longer than the deadline.
 * Opaque and mintable only by `PingWatch.tick`.
 */
export type UnansweredPing = {
	readonly [UNANSWERED]: never;
	/** The deadline that ran out, for the reason shown to the operator. */
	readonly deadlineMs: number;
};

/** One socket's PING ledger. One instance per liveness timer. */
export class PingWatch {
	/** No inbound frame for this long, and the socket is presumed dead. */
	readonly deadlineMs: number;
	readonly #intervalMs: number;
	/** The tick at which the oldest still-unanswered PING was asked. */
	#unansweredSince: number | null = null;

	constructor(pingIntervalMs: number) {
		this.#intervalMs = pingIntervalMs;
		this.deadlineMs = 2 * pingIntervalMs + 1000;
	}

	/**
	 * One tick of the liveness timer. Returns the proof when the socket has
	 * failed to answer; otherwise returns null and records that a PING is
	 * asked at `now` — the caller sends it.
	 *
	 * The PING is recorded even when the socket was not open to be asked: a
	 * handshake that never completes is unanswered too, and must still run
	 * out the deadline.
	 *
	 * The sole constructor of `UnansweredPing`.
	 */
	tick(now: number, lastSeen: number): UnansweredPing | null {
		// Any frame at or after the PING answers it: DCS speaks from one loop.
		if (this.#unansweredSince !== null && lastSeen >= this.#unansweredSince) this.#unansweredSince = null;
		if (this.#unansweredSince !== null
			&& now - this.#unansweredSince >= this.#intervalMs
			&& now - lastSeen > this.deadlineMs) {
			return { deadlineMs: this.deadlineMs } as UnansweredPing;
		}
		this.#unansweredSince ??= now;
		return null;
	}
}
