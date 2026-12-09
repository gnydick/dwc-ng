/**
 * What the Shaping screen's header RESET and ABORT do when they are clicked.
 *
 * Its own module, and plain TypeScript, for two reasons.
 *
 * The header is EAGER chrome: it is on screen before the Shaping Lab's chunk
 * has landed, and it is still on screen if that chunk never lands. The Lab's
 * service lives in the chunk. So a click here cannot assume a service — and
 * ABORT is the one control that has to work exactly then, when the screen
 * behind it is broken. This module is what decides, per click, whether there is
 * a service to ask, and what to do when there is not. It imports nothing from
 * the chunk.
 *
 * And a click is testable here: this workspace has no DOM harness, so the
 * handlers are functions over their dependencies, and a test calls them with a
 * loader that rejects (test/shaping-header.test.ts).
 *
 * @invariant header-abort-sends-without-the-lab
 * @rung 6  choke-point — `abortFromHeader` is the header ABORT's whole click
 *          handler (compose/cards.tsx calls it and nothing beside it), and it
 *          has two arms that both send: the Lab's service when the chunk has
 *          landed, `abortMachine` directly when it has not. It never awaits
 *          the chunk, so a chunk that is slow, pending for ever or failed
 *          cannot stand between the click and the send. The direct arm uses
 *          the same `abortMachine`, so the code is `cmd.abortMotion`'s and the
 *          unknown-firmware rule is the same one
 * @why the chunk failing to load is a state in which the operator cannot see
 *      the screen and may still have a machine moving — from another tab, a
 *      macro, or a run started before a reload. Before this the click awaited
 *      the import, so a rejected import sent nothing and left an unhandled
 *      rejection
 */
import { abortMachine, type AbortResult, type AbortState, abortStateText, type AbortTarget } from "../control/machineAbort.ts";

/** The two members of the Lab's service the header calls. */
export type HeaderService = {
	readonly abort: () => Promise<void>;
	readonly reset: () => void;
};

/**
 * What the header itself has to say — only ever about a click it handled
 * WITHOUT the Lab, because with the Lab the Lab's own cards say it.
 */
export type HeaderNote =
	| { readonly kind: "none" }
	| { readonly kind: "abort"; readonly state: AbortResult | Extract<AbortState, { readonly kind: "sending" }> }
	| { readonly kind: "reset-failed"; readonly why: string };

export type HeaderDeps = {
	/**
	 * This screen's service, or null while the Lab's chunk has not landed.
	 * Synchronous: a click does not wait to ask.
	 */
	readonly service: () => HeaderService | null;
	/** Load the chunk. May reject, and may never settle. */
	readonly load: () => Promise<unknown>;
	/** Where an ABORT goes when there is no service to send it. */
	readonly target: () => AbortTarget;
	readonly note: (note: HeaderNote) => void;
};

/**
 * ABORT. Never rejects, and never waits for the chunk.
 *
 * With no chunk there is no service, so this tab has no run of its own to stop
 * first — a run is begun only through the service — and the empty list handed
 * to `abortMachine` is the truth rather than an omission.
 */
export async function abortFromHeader(deps: HeaderDeps): Promise<void> {
	let service: HeaderService | null = null;
	try {
		service = deps.service();
	} catch {
		// A service that cannot be built is the same case as a chunk that did
		// not land: there is nothing to ask, and the stop still goes.
		service = null;
	}
	if (service !== null) {
		deps.note({ kind: "none" });
		await service.abort();
		return;
	}
	await abortMachine(deps.target(), [], state => { deps.note({ kind: "abort", state }); });
}

/**
 * RESET. Never rejects.
 *
 * With no chunk there is no screen state to reset, so there is nothing to do
 * but load it — and say so when that fails, rather than leave a button that
 * does nothing.
 */
export async function resetFromHeader(deps: HeaderDeps): Promise<void> {
	try {
		let service = deps.service();
		if (service === null) {
			await deps.load();
			service = deps.service();
		}
		if (service === null) throw new Error("it loaded and still gave no service");
		service.reset();
		deps.note({ kind: "none" });
	} catch (err) {
		deps.note({ kind: "reset-failed", why: err instanceof Error ? err.message : String(err) });
	}
}

/** The header's sentence, shown as the button's tooltip. Empty for nothing. */
export function headerNoteText(note: HeaderNote): string {
	switch (note.kind) {
		case "none":
			return "";
		case "abort":
			return `${abortStateText(note.state)} The Shaping screen has not loaded, so this was sent without it.`;
		case "reset-failed":
			return `RESET did nothing: the Shaping screen could not be loaded (${note.why}). Reload the page.`;
		default: {
			const unhandled: never = note;
			throw new Error(`unknown header note: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

/** Did the header's own click end in something the operator has to act on? */
export function headerNoteBad(note: HeaderNote): boolean {
	switch (note.kind) {
		case "none":
			return false;
		case "abort":
			return note.state.kind === "failed" || note.state.kind === "no-form";
		case "reset-failed":
			return true;
		default: {
			const unhandled: never = note;
			throw new Error(`unknown header note: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}
