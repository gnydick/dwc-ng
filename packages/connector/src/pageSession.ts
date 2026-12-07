import type { Connector } from "./types.ts";

/**
 * Hand the board's session back when the page goes away, and take it again if
 * the same page is brought back.
 *
 * Why this is transport-level and not a nicety (GIT_110 requirement 3). A
 * closed tab or a refresh used to leave the session held until the board idled
 * it out — and the board has four of them, or fewer. Nothing in the UI released
 * it, because no `unload` handler existed at all.
 *
 * Which events. `pagehide` and `pageshow`, never `beforeunload`: a page is
 * frequently discarded without `beforeunload` ever firing, and `pagehide` is
 * the last point a page reliably gets. It also covers the tab that goes into
 * the bfcache, where the page is frozen with its session still held;
 * `pageshow` is that page coming back out.
 *
 * NOT `visibilitychange` (GIT_232; Gabe, 2026-12-07). A tab that is merely
 * not visible — a background tab, a phone switched to another app — stays
 * connected and keeps its session slot, on phone and desktop alike, as stock
 * DWC does. Releasing there was the earlier trade (a hidden tab holds a slot
 * rather than a live view) and it lost data: neither board surface keeps a
 * reply for a client that has no session, so everything the printer said while
 * the tab was away was gone outright, not delayed. The host type below carries
 * no document at all, so this handler cannot read visibility.
 *
 * @invariant hidden-tab-stays-connected
 * @rung 3  tests. `test/background-console.test.ts` drives both transports
 *          against mock-duet through this handler with the tab not visible,
 *          and `test/session.test.ts` asserts that a visibility change calls
 *          nothing. The structure adds less than the claim: `PageLifecycleHost`
 *          has no `document`, so THIS module cannot observe visibility — but
 *          any other module can still subscribe to `visibilitychange` and call
 *          `disconnect()`, and no lint looks for that.
 * @why a console that drops what the printer said while the operator looked at
 *      another tab reads as "nothing happened" — and a fault or a job-end
 *      message is exactly what gets missed.
 * @debt The promotion owed is a source fence, in the shape of
 *       test/clock-fence.test.ts, failing on any `visibilitychange` or
 *       `visibilityState` reference in a module that can reach a Connector
 *       (rung 4). It does not exist. Separately, the name of the function
 *       below still says "WhileHidden" from the trade this replaced.
 *
 * Neither half is fire-and-forget in the wrong direction: the connector's own
 * goodbye is best-effort (see session.ts), and the resume only runs if THIS
 * handler is what released the session, so a page that was already
 * disconnected — or one the operator disconnected deliberately — is not
 * silently reconnected behind them.
 */
export interface PageLifecycleHost {
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: string, listener: () => void): void;
}

/**
 * Wire the handlers and return the unsubscribe. In a non-browser host (the
 * node test runner, SSR) there is no page to unload, so this is a no-op and
 * the caller needs no environment check of its own.
 */
export function releaseSessionWhileHidden(
	connector: Connector,
	host: PageLifecycleHost | null = defaultHost(),
): () => void {
	if (host === null) return () => undefined;

	let releasedByUs = false;
	// One chain: a fast hide/show/hide cannot interleave a connect with the
	// disconnect it is meant to follow.
	let chain: Promise<unknown> = Promise.resolve();
	const run = (op: () => Promise<unknown>): void => {
		chain = chain.then(op, op).then(() => undefined, () => undefined);
	};

	const hide = (): void => {
		if (releasedByUs || connector.status === "disconnected") return;
		releasedByUs = true;
		run(() => connector.disconnect());
	};
	const show = (): void => {
		if (!releasedByUs) return;
		releasedByUs = false;
		run(() => connector.connect());
	};

	host.addEventListener("pagehide", hide);
	host.addEventListener("pageshow", show);

	return () => {
		host.removeEventListener("pagehide", hide);
		host.removeEventListener("pageshow", show);
	};
}

function defaultHost(): PageLifecycleHost | null {
	const host = globalThis as unknown as Partial<PageLifecycleHost> & { document?: unknown };
	if (typeof host.addEventListener !== "function") return null;
	// A page, not merely an event target: a worker or node has no document.
	if (host.document === undefined) return null;
	return host as PageLifecycleHost;
}
