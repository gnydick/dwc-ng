/**
 * What the board says the machine is doing, and what the UI shows for it.
 *
 * `state.status` arrives as text. dwc-ng supports two pinned firmware lines at
 * once (.claude/rules/reference-material.md) and their status sets differ by
 * one value: RRF 3.7.1 adds `held`, a feed hold started with M25.1 and
 * released with M24 (reference/3.7/duet-gcode.md, M25.1). A later firmware can
 * add another. So the text is read ONCE, here, into a value that is either one
 * of the statuses both vendored enums name or an unknown one that keeps the
 * name the board gave, and everything that depends on the status switches on
 * that value with no default arm.
 *
 * The status needs no firmware line to be read: a board that reports `held`
 * is held, whichever line it says it is.
 *
 * IN om/ AND NOT IN A CARD: the preflight strip, the job card and the Jobs
 * view all ask the same question of the same field.
 */

/**
 * Every status the two pinned lines report: reference/objectmodel/src/state/
 * MachineStatus.ts (3.6.3) and reference/3.7/objectmodel/src/state/
 * MachineStatus.ts (3.7.1, which adds `held`). test/machine-status.test.ts
 * reads both files and fails when this list is not their union.
 */
export const MACHINE_STATUSES = [
	"disconnected", "starting", "updating", "off", "halted", "held", "pausing", "paused",
	"resuming", "cancelling", "processing", "simulating", "busy", "changingTool", "idle",
] as const;
export type KnownMachineStatus = (typeof MACHINE_STATUSES)[number];

/** Shown for a status that is no text at all, so the place is never blank. */
const NO_STATUS_TEXT = "unknown";

/**
 * One reading of `state.status`.
 *
 * @invariant machine-status-is-read-once-and-switched-exhaustively
 * @rung 7  sole-constructor type — the constructor is private and `read` is
 *          the only way to get one, so `known` is one of `MACHINE_STATUSES`
 *          or null and nothing else. `jobViewOf`, `preflightTone` and `isIdle` take this
 *          type, not text, and each is a `switch` over `known` that names
 *          every status and ends in `unhandledStatus(x: never)`: a status
 *          added to the list stops compilation at all three until each says what
 *          it shows or answers, and an unknown one is the `null` case, which is given no
 *          known status's colour, job state or control
 * @why the status was compared to string literals in three components, each
 *      with a branch for "anything else": the job card offered Pause and a
 *      busy chip for every status that was not `paused`. `held` — where the
 *      firmware refuses M25 and M24 is the control — fell into that branch,
 *      and so would any status a later firmware adds
 */
export class MachineStatus {
	/** The status, when it is one both vendored enums name; null otherwise. */
	readonly known: KnownMachineStatus | null;
	/** What to show: the board's own word for it, known or not. Never blank. */
	readonly text: string;

	private constructor(known: KnownMachineStatus | null, text: string) {
		this.known = known;
		this.text = text;
	}

	/** Read whatever `state.status` holds. Total: there is no input it refuses. */
	static read(raw: unknown): MachineStatus {
		if (typeof raw !== "string" || raw.trim() === "") return new MachineStatus(null, NO_STATUS_TEXT);
		// A lookup in the list, not in an object: `toString` and `__proto__`
		// are not statuses.
		const known = MACHINE_STATUSES.find(s => s === raw) ?? null;
		return new MachineStatus(known, raw);
	}
}

/** The `default:` arm of every status switch. Reaching it is a compile error. */
function unhandledStatus(status: never): never {
	throw new Error(`unhandled machine status: ${String(status)}`);
}

/** The chip colours (app.css `.chip-ok` and so on); "plain" is the bare chip. */
export type StatusTone = "ok" | "busy" | "warn" | "fault" | "plain";

/**
 * The colour of the preflight strip's status chip.
 *
 * Every 3.6.3 status has the colour it had before `held` existed; `held` has
 * the colour of `paused`, the other state in which motion has been stopped on
 * purpose and M24 carries on.
 */
export function preflightTone(status: MachineStatus): StatusTone {
	const known = status.known;
	if (known === null) return "plain";
	switch (known) {
		case "idle":
			return "ok";
		case "processing":
		case "busy":
			return "busy";
		case "paused":
		case "held":
			return "warn";
		case "halted":
			return "fault";
		case "disconnected":
		case "starting":
		case "updating":
		case "off":
		case "pausing":
		case "resuming":
		case "cancelling":
		case "simulating":
		case "changingTool":
			return "plain";
		default:
			return unhandledStatus(known);
	}
}

/**
 * The machine is doing nothing and is ready to be moved: `idle` and no other
 * status. `held` is not idle, and neither is a status this build does not
 * know — a caller that will move the machine must not take either for one.
 */
export function isIdle(status: MachineStatus): boolean {
	const known = status.known;
	if (known === null) return false;
	switch (known) {
		case "idle":
			return true;
		case "disconnected":
		case "starting":
		case "updating":
		case "off":
		case "halted":
		case "held":
		case "pausing":
		case "paused":
		case "resuming":
		case "cancelling":
		case "processing":
		case "simulating":
		case "busy":
		case "changingTool":
			return false;
		default:
			return unhandledStatus(known);
	}
}

/**
 * What the job card and the Jobs view make of a status.
 *
 *  - `none`: no job is on the machine.
 *  - `active`: one is, with the chip colour and the ONE toggle that goes with
 *    it — `pause` sends M25, `resume` sends M24.
 *  - `unknown`: the board reported a status this build does not know. It is
 *    shown by name and offers nothing: it is neither "a job is running" nor
 *    "no job is running".
 */
export type JobView =
	| { readonly kind: "none" }
	| { readonly kind: "active"; readonly tone: "busy" | "warn"; readonly toggle: "pause" | "resume" }
	| { readonly kind: "unknown"; readonly text: string };

/**
 * A job is on the machine: determined by STATUS alone, which is the
 * authoritative run state and covers every printing state (processing,
 * paused, …). NOT by job.file presence: DSF keeps the SELECTED file in
 * job.file while fully idle, so a "named file loaded" test reports a phantom
 * job on an idle SBC — and, via JobDetailsBody, disables Start Print because
 * the UI believes a print is already running. Standalone rr_ merely hid this
 * by null-fielding job.file when idle. Selection is a separate concept from
 * running; only the status says a job is active.
 *
 * `held` counts as a job on the machine. The firmware also reports it when a
 * feed hold stops a macro or a console move with no job running; the status
 * alone cannot tell the two apart, and M24 is the release for both.
 */
export function jobViewOf(status: MachineStatus): JobView {
	const known = status.known;
	if (known === null) return { kind: "unknown", text: status.text };
	switch (known) {
		case "processing":
		case "pausing":
		case "resuming":
		case "cancelling":
		case "simulating":
			return { kind: "active", tone: "busy", toggle: "pause" };
		case "paused":
			return { kind: "active", tone: "warn", toggle: "resume" };
		// M25 is rejected while a feed hold is active and M24 releases it
		// (reference/3.7/duet-gcode.md, M25 and M24), so Resume is the toggle.
		case "held":
			return { kind: "active", tone: "warn", toggle: "resume" };
		case "disconnected":
		case "starting":
		case "updating":
		case "off":
		case "halted":
		case "busy":
		case "changingTool":
		case "idle":
			return { kind: "none" };
		default:
			return unhandledStatus(known);
	}
}
