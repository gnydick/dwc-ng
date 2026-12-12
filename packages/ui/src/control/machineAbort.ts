/**
 * ABORT: stop the machine, and stop this tab from sending it anything more.
 *
 * Gabe, 2026-12-09 (#254): "cancel should cancel, period", and "an ABORT
 * button to stop all machine motion". Two halves, and the order between them
 * is the design:
 *
 *  1. every run this tab has in flight is STOPPED — it may send nothing more,
 *     not its next step and not its restore;
 *  2. then the firmware line's stop command goes out (`cmd.abortMotion`).
 *
 * Stopped first, synchronously, before the first await. A run left live while
 * the abort is on the wire can put its next move behind it: the board drops
 * what it had queued, and then receives a fresh `G1` from a loop that has not
 * heard yet. And the stop must not wait for the board's answer, because the
 * case this button exists for is a board that is not answering.
 *
 * The restore is skipped on purpose. A run's restore gives the tool back and
 * returns the carriage (shaping/procedure.ts, `restoreFor`) — that is motion,
 * and motion is what ABORT is for stopping. The screen says the machine was not
 * put back instead (shaping/copy.ts).
 *
 * IN control/ AND NOT IN shaping/: stopping the machine is not a shaping act,
 * and `sendCode` is fenced out of shaping/ (test/shaping-motion-fence.test.ts).
 *
 * NOT the emergency stop. This goes through `sendCode` like any other code, so
 * it queues with the transport's other requests and the dev write guard can
 * refuse it (dev/writeGuard.ts). `cmd.emergencyStop` is the one payload with a
 * path around both.
 */
import type { ConnectorWrites } from "@dwc-ng/connector";
import { type FirmwareLine, firmwareLineOf, reportedFirmware } from "../om/firmware.ts";
import type { ObjectModel } from "../om/types.ts";
import { cmd } from "./commands.ts";

/** Which of the operator's two buttons stopped a run. */
export type StoppedBy = "abort" | "reset";

let trip: (stop: SendStop, by: StoppedBy) => void;

/**
 * One run's "send nothing more", readable by the run and settable only here.
 *
 * @invariant only-an-operator-stop-skips-a-restore
 * @rung 6  choke-point — `Procedure.run` skips its restore for exactly one
 *          reason, a `SendStop` that reads stopped, and the flag is a
 *          `#`-private field with no setter: the only writer is `trip`, a
 *          module-local binding handed out by nothing. The two functions that
 *          call it are `abortMachine` and `abandonRun` below. The class is
 *          nominal (the `#` name), so `{ stopped: true }` is not one, and a
 *          stop is one-way: nothing un-trips it, so a run cannot be resumed
 *          into sending after the operator stopped it
 * @why the restore is the lab's promise that the machine is handed back as it
 *      was found (shaping/procedure.ts, `restore-is-structural`). A second,
 *      quieter way to skip it would leave a machine on the wrong shaper under a
 *      screen that says nothing
 * @debt both trip functions are exported, so the rung is held one level up by
 *       who calls them: only compose/shapingService.ts, which
 *       test/machine-abort.test.ts scans for. Promote to 7 by having the
 *       service own the minting — a `SendStop` whose trip is returned only to
 *       the code that constructed it — so a second caller has nothing to call
 */
export class SendStop {
	#by: StoppedBy | null = null;

	/** True once the operator has stopped this run. Never goes back to false. */
	get stopped(): boolean {
		return this.#by !== null;
	}

	/** Who stopped it, or null while it is live. The FIRST stop is the one
	 *  recorded: a run ABORT ended is not re-labelled by a later RESET. */
	get stoppedBy(): StoppedBy | null {
		return this.#by;
	}

	static {
		trip = (stop: SendStop, by: StoppedBy): void => { stop.#by ??= by; };
	}
}

/**
 * Stop a run WITHOUT sending the machine anything — RESET's half.
 *
 * A run the screen has let go of must not go on driving the machine where
 * nobody can see it, and RESET sends nothing, so its restore cannot go out
 * either. The caller says so on screen.
 */
export function abandonRun(stop: SendStop): void {
	trip(stop, "reset");
}

/** What ABORT is doing, or did. `idle` is the state before anyone pressed it. */
export type AbortState =
	| { readonly kind: "idle" }
	| { readonly kind: "sending"; readonly code: string }
	/** The board took the code. `reply` is whatever it answered, "" for nothing. */
	| { readonly kind: "sent"; readonly code: string; readonly reply: string }
	/** The code did not reach the board, or the board refused the request. */
	| { readonly kind: "failed"; readonly code: string; readonly why: string }
	/** The board is on no pinned firmware line, so there is no code to send. */
	| { readonly kind: "no-form"; readonly reported: string };

export type AbortResult = Exclude<AbortState, { readonly kind: "idle" | "sending" }>;

/**
 * What ABORT did, in the one sentence every surface that reports it uses.
 *
 * The three endings are different jobs for the operator, so each says what
 * reached the machine: a code the board took, a code that never arrived, and
 * no code at all. The last two name the emergency stop, because they are the
 * two in which the machine may still be moving.
 */
export function abortStateText(state: AbortState): string {
	switch (state.kind) {
		case "idle":
			return "";
		case "sending":
			return `ABORT: sending ${state.code}…`;
		case "sent":
			return state.reply === ""
				? `ABORT sent (${state.code}).`
				: `ABORT sent (${state.code}). The board answered: ${state.reply}`;
		case "failed":
			// The instruction leads: a one-line slot cuts the END of a long sentence, so the
			// detail goes last and the instruction is what stays visible.
			return `ABORT DID NOT REACH THE MACHINE. IF IT IS MOVING, PRESS STOP. (${state.code}: ${state.why})`;
		case "no-form":
			return `ABORT SENT NOTHING. IF IT IS MOVING, PRESS STOP. (${
				state.reported === "" ? "the board has not reported its firmware version" : `no stop command for firmware ${state.reported}`
			})`;
		default: {
			const unhandled: never = state;
			throw new Error(`unknown abort state: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}

export type AbortTarget = {
	readonly connector: Pick<ConnectorWrites, "sendCode">;
	/** The object model as it is NOW; the firmware line is read off it here. */
	readonly om: Pick<ObjectModel, "boards">;
};

/**
 * Stop every given run, then send the firmware line's stop command.
 *
 * @invariant abort-stops-the-tab-before-it-is-sent
 * @rung 6  choke-point — this is the only function that sends
 *          `cmd.abortMotion`, and it takes the runs to stop as a REQUIRED
 *          argument and trips them above its first `await`. A caller cannot
 *          send the abort and forget the run: there is no second sender, and an
 *          empty list is something it has to write
 * @why see the module header: a run that outlives the abort sends the next
 *      move behind it
 *
 * An unknown firmware line sends NOTHING — the pattern every other
 * line-dependent command here follows (shaping/accelPresence.ts
 * `firmware-unknown`, om/bedChamberHeaters.ts): no form is guessed for a board
 * that is on neither pinned line. The runs are still stopped, which is the half
 * of ABORT that does not depend on the board.
 *
 * Never rejects: a stop button whose failure is an unhandled rejection is a
 * stop button that fails silently.
 */
export async function abortMachine(
	target: AbortTarget,
	runs: readonly SendStop[],
	report: (state: AbortResult | Extract<AbortState, { readonly kind: "sending" }>) => void,
): Promise<AbortResult> {
	for (const run of runs) trip(run, "abort");

	const done = (result: AbortResult): AbortResult => {
		report(result);
		return result;
	};

	const line: FirmwareLine | null = firmwareLineOf(target.om);
	switch (line) {
		case null:
			return done({ kind: "no-form", reported: reportedFirmware(target.om) });
		case "3.6":
		case "3.7": {
			const code = cmd.abortMotion(line);
			report({ kind: "sending", code });
			try {
				return done({ kind: "sent", code, reply: (await target.connector.sendCode(code)).trim() });
			} catch (err) {
				return done({ kind: "failed", code, why: err instanceof Error ? err.message : String(err) });
			}
		}
		default: {
			const unhandled: never = line;
			throw new Error(`unhandled firmware line: ${String(unhandled)}`);
		}
	}
}
