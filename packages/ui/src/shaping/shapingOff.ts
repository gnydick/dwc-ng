/**
 * Is the machine running unshaped with this tool's workflow unfinished?
 *
 * A Measure and a Sweep leave shaping OFF (#258; Gabe, 2026-12-09: "Stay off,
 * with a warning: … a constant warning on the screen while shaping is off and
 * the workflow is unfinished"). This module is that sentence as a predicate,
 * and nothing else: no signal, no storage, no G-code. Both of its inputs are
 * things the screen already holds — the board's own `move.shaping`, and the
 * tool's results record — so the warning has no state of its own to fall out
 * of step with either.
 *
 * UNFINISHED, precisely: the tool is KNOWN to have no applied shaper
 * (`AppliedReading`, shaping/store.ts — `known` with `applied: null`). A run
 * that states `M593 P"none"` clears the record and writes that to the tool's
 * results file at once (compose/shapingService.ts, `MotionSlot.shaperStated`),
 * and Apply — sent, or written into the tool's macro — sets it. So "no applied
 * shaper since the tool's last Measure" is one reading that a page reload
 * reads back, and a tool that has never had a shaper applied at all reads the
 * same as one whose Measure just switched it off (Gabe, 2026-12-09: "Yes, any
 * tool with no shaper"): on both machines the operator is about to print
 * unshaped.
 *
 * NOT unfinished: a tool whose file has not been read yet. That is `unread`,
 * a separate arm of the reading, and the predicate takes the reading rather
 * than a results record so that "not read" cannot arrive here looking like
 * "nothing applied" — a `ToolResults` is not assignable to the parameter.
 *
 * @invariant shaping-off-warning-has-one-predicate
 * @rung 6  choke-point — `shapingOffUnfinished` is the one expression that
 *          decides the warning, and `shaperLive` is the one reading of "is the
 *          board running a shaper": the status card's Running row and the
 *          warning beside it both call it, so the row cannot say "no shaper
 *          configured" over a warning that thinks one is live. The warning's
 *          words come from `shapingOffText` (shaping/copy.ts), which takes
 *          this predicate's boolean and nothing else.
 *          test/shaping-measure-leaves-off.test.ts pins the card's source to
 *          those three calls and walks the four input combinations;
 *          test/shaping-off-survives-reload.test.ts holds a file's download
 *          open and reads the predicate while it is on the way
 * @why the run that switches shaping off is the screen's own, and the print
 *      that follows is not. An operator who measures, is called away and
 *      prints later prints unshaped unless something on the screen still says
 *      so — and a second reading of "is shaping off" beside the first is how
 *      that something goes quiet while the row above it still says none
 * @debt nothing stops a new surface reading `move.shaping.type` for itself —
 *       a new bypass route, which is what rung 6 fails to. Promote to 7 by
 *       making the board's shaper a parsed value (`Unshaped | Shaped`) minted
 *       where the object model is conformed, so the raw `type` string has no
 *       reader left
 */
import type { Shaping } from "../om/types.ts";
import type { AppliedReading } from "./store.ts";

/**
 * Is the board running a shaper?
 *
 * "none" is RRF's word for off on both supported lines (3.6.3 and 3.7.1 report
 * `move.shaping.type` identically). The empty string is a model that has not
 * reported one yet, and is read as off for the reason the warning errs that
 * way: a shaper claimed on no evidence is the expensive mistake.
 */
export function shaperLive(board: Pick<Shaping, "type">): boolean {
	return board.type !== "none" && board.type !== "";
}

/**
 * Should the Shaping screen warn that shaping is off?
 *
 * Both halves, because either one alone is the wrong warning. The board alone
 * would keep warning after the operator wrote a shaper into the tool's macro,
 * which takes effect at the next tool change and is a finished workflow. The
 * record alone would warn over a machine that is plainly shaped — a shaper set
 * from the console, or by a tool change's own macro.
 *
 * And it waits for the card: while the tool's file is unread there is no
 * record to be unfinished, so a page that has only just loaded says nothing
 * rather than warning over a tool whose file says a shaper is applied.
 */
export function shapingOffUnfinished(board: Pick<Shaping, "type">, record: AppliedReading): boolean {
	return !shaperLive(board) && record.kind === "known" && record.applied === null;
}
