/**
 * Is the machine running unshaped?
 *
 * A Measure and a Sweep leave shaping OFF (#258; Gabe, 2026-12-09: "Stay off,
 * with a warning: … a constant warning on the screen while shaping is off").
 * This module is that sentence as a predicate, and nothing else: no signal, no
 * storage, no G-code. Its ONE input is the board's own `move.shaping`, which
 * the screen already holds, so the warning has no state of its own to fall out
 * of step with the machine.
 *
 * The machine is the only source (Gabe, 2026-12-09: "the file shouldn't be the
 * source, the state of the machine should be the source"). The tool's results
 * file is not read here at all. The words, as the owner uses them (the same
 * day: "applied is the current setting, configured is when it is written to
 * tpost"): the shaper the board is running now is the APPLIED one, and this
 * module reads exactly that. A shaper written into the tool's macro is
 * CONFIGURED, and the results file's record is neither of them. A shaper
 * switched off from the console left the file's record saying there was one;
 * the warning that read the file said nothing over an unshaped machine.
 *
 * Three readings, not two. A model that has not reported its shaper yet
 * (`emptyModel`, om/types.ts, boots `move.shaping.type` as "") is UNREPORTED:
 * neither off nor running. The warning does not show for it, so a page that
 * has only just loaded says nothing until the board has spoken.
 *
 * @invariant shaping-off-warning-has-one-predicate
 * @rung 6  choke-point — `boardShaper` is the one reading of the board's
 *          shaper, and `shapingIsOff` and `appliedTo` are its two
 *          readers: the status card's Applied row and the warning beside it
 *          both come from it, so the row cannot show a shaper over a warning
 *          that thinks there is none. The warning's words come from
 *          `shapingOffText` (shaping/copy.ts), which takes `shapingIsOff`'s
 *          boolean and nothing else. `shapingIsOff` has one parameter, the
 *          board's shaper: a results record cannot be handed to it.
 *          test/shaping-measure-leaves-off.test.ts pins the card's source to
 *          those three calls and walks the three readings;
 *          test/shaping-off-follows-the-machine.test.ts drives a real object
 *          model store from boot through off, running and off again
 * @why the run that switches shaping off is the screen's own, and the print
 *      that follows is not. An operator who measures, is called away and
 *      prints later prints unshaped unless something on the screen still says
 *      so — and a second source for "is shaping off" beside the board is how
 *      that something went quiet on a machine that was plainly unshaped
 * @debt nothing stops a new surface reading `move.shaping.type` for itself —
 *       a new bypass route, which is what rung 6 fails to. Promote to 7 by
 *       making the board's shaper a parsed value minted where the object
 *       model is conformed, so the raw `type` string has no reader left
 */
import type { Shaping } from "../om/types.ts";

/** The shaper applied on the board now, as far as the board has said. */
export type BoardShaper = "unreported" | "off" | "running";

/**
 * The one reading of the board's shaper.
 *
 * "none" is RRF's word for off on both supported lines (3.6.3 and 3.7.1 report
 * `move.shaping.type` identically). The empty string is no board's word: it is
 * what the model boots with, and it stands until the board reports.
 */
export function boardShaper(board: Pick<Shaping, "type">): BoardShaper {
	if (board.type === "") return "unreported";
	return board.type === "none" ? "off" : "running";
}

/**
 * Should the Shaping screen warn that shaping is off?
 *
 * Only when the board SAYS it is off. Not before it has reported: a warning on
 * no evidence would flash on every load of a shaped machine.
 */
export function shapingIsOff(board: Pick<Shaping, "type">): boolean {
	return boardShaper(board) === "off";
}

/**
 * The shaper APPLIED to one tool: what the board runs now, when that tool is
 * the one on the machine.
 *
 * The owner's word (Gabe, 2026-12-09: "applied if it is the current state of
 * the selected tool. configured if it is what is in the tpost file. it can be
 * neither/none"; and "yes, sent is applied."). The board has ONE shaper, and it
 * is the current tool's. For any other tool nothing is applied, whatever the
 * board runs.
 */
export type Applied =
	| { readonly kind: "unreported" }
	| { readonly kind: "not-current" }
	| { readonly kind: "none" }
	| { readonly kind: "shaper"; readonly board: Shaping };

/**
 * What is applied to `tool`, from the board and from nothing else.
 *
 * `currentTool` is `state.currentTool`: -1 when the machine holds no tool.
 * The board's shaper goes through `boardShaper`, so this and the warning
 * cannot read the board two ways (`shaping-off-warning-has-one-predicate`).
 */
export function appliedTo(tool: number, currentTool: number, board: Shaping): Applied {
	const reading = boardShaper(board);
	if (reading === "unreported") return { kind: "unreported" };
	if (tool !== currentTool) return { kind: "not-current" };
	return reading === "off" ? { kind: "none" } : { kind: "shaper", board };
}
