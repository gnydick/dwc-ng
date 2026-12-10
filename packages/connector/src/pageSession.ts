import type { SessionOwner } from "./types.ts";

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
 * the tab was away was gone outright, not delayed.
 *
 * Neither half is fire-and-forget in the wrong direction: the connector's own
 * goodbye is best-effort (see session.ts), and the resume only runs if THIS
 * handler is what released the session, so a page that was already
 * disconnected — or one the operator disconnected deliberately — is not
 * silently reconnected behind them.
 *
 * @invariant hidden-tab-stays-connected
 * @rung 6  choke-point the types hold. Ending a session is an operation on
 *          `SessionOwner`, not on `Connector`. The app shares its connector
 *          with every card, service and store as a plain `Connector`
 *          (`AppServices` in ui/src/shell/context.ts), so a hang-up written
 *          anywhere in them does not compile. One place holds the handle that
 *          can: the composition root, ui/src/App.tsx, which uses it for its
 *          own teardown and hands it to this function — and this function's
 *          host subscribes only to a `PageLifecycleEvent`, a closed set with
 *          no visibility event in it. Two scans stand behind the types.
 *          test/session-owner.test.ts fails if any app module other than
 *          App.tsx and its dev write guard names `SessionOwner`, which is
 *          what a cast needs; it also holds the compile error under a
 *          ts-expect-error directive. test/visibility-fence.test.ts fails on
 *          any code in connector/src or ui/src that subscribes to the page's
 *          visibility event or reads its visibility state, App.tsx included.
 *          Behaviour stays driven end to end by
 *          test/background-console.test.ts (both transports, tab not visible)
 *          and test/session.test.ts (a visibility change calls nothing).
 * @why a console that drops what the printer said while the operator looked at
 *      another tab reads as "nothing happened" — and a fault or a job-end
 *      message is exactly what gets missed.
 * @debt Not rung 7, and why. The split is in the types only: the object the
 *       context shares is the same object App.tsx holds, so a cast through
 *       `any`, or a type spelled `ReturnType<typeof createConnector>`, still
 *       reaches `disconnect` and neither scan sees it. The promotion is to
 *       share a view that has no such method at run time. The compile error
 *       is raised by the typecheck, which runs at push to main
 *       (tools/tier-merge.mjs) and in the ui build, not at commit. The
 *       visibility fence is a line scan: it does not see a read through an
 *       alias or an event name built from pieces, and it does not cover blur,
 *       focus, freeze or resume. Accepted limit, not debt to close (Gabe,
 *       2026-12-07, #232 "Console stops collecting printer replies while the
 *       tab is in the background"): on rr_ a tab whose poll gap passes the
 *       board's 8 s session timeout loses unread replies. Measured on
 *       desktop: headed Edge, tab hidden 752 s, 753 requests, max gap
 *       1484 ms, no session cull. It stays reachable where a browser freezes
 *       the page outright. Separately, the name of the function below still
 *       says "WhileHidden" from the trade this replaced.
 */

/** The page events this handler acts on. Visibility is not one of them. */
export type PageLifecycleEvent = "pagehide" | "pageshow";

export interface PageLifecycleHost {
	addEventListener(type: PageLifecycleEvent, listener: () => void): void;
	removeEventListener(type: PageLifecycleEvent, listener: () => void): void;
}

/**
 * Wire the handlers and return the unsubscribe. In a non-browser host (the
 * node test runner, SSR) there is no page to unload, so this is a no-op and
 * the caller needs no environment check of its own.
 */
export function releaseSessionWhileHidden(
	connector: SessionOwner,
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
