/**
 * What shaper is the machine running, and is it this tool's?
 *
 * A Measure and a Sweep leave shaping OFF (#258). This module is the reading
 * of the board that says so, and nothing else: no signal, no storage, no
 * G-code. Its input is the board's own `move.shaping`, which the screen
 * already holds, so the RUNNING line has no state of its own to fall out of
 * step with the machine.
 *
 * The machine is the only source (Gabe, 2026-12-09: "the file shouldn't be the
 * source, the state of the machine should be the source"). The tool's results
 * file is not read here at all. The words, as the owner uses them (the same
 * day: "applied is the current setting, configured is when it is written to
 * tpost"): the shaper the board is running now is the APPLIED one, and this
 * module reads exactly that. A shaper written into the tool's macro is
 * CONFIGURED, and the results file's record is neither of them. A shaper
 * switched off from the console left the file's record saying there was one;
 * a screen that read the file said nothing of an unshaped machine.
 *
 * The screen once carried a constant shaping-off warning beside the Applied
 * row, from a second reader of this module. The owner removed it (Gabe,
 * 2026-12-10: "and it doesn't need SHAPING IS OFF"), and its predicate and
 * words went with it. The RUNNING line's "none" is what says the machine is
 * unshaped.
 *
 * Three readings, not two. A model that has not reported its shaper yet
 * (`emptyModel`, om/types.ts, boots `move.shaping.type` as "") is UNREPORTED:
 * neither off nor running. The RUNNING line shows a dash for it, so a page that
 * has only just loaded does not say "none" until the board has spoken.
 *
 * @invariant board-shaper-has-one-reading
 * @rung 6  choke-point — `boardShaper` is the one reading of the board's
 *          shaper, and `appliedTo` is its one reader: the status card's
 *          RUNNING line and its Apply tick come from one call of it
 *          (shaping/steps.ts `liveApplied`). `appliedTo` takes the tool, the
 *          machine's tool and the board's shaper: a results record cannot be
 *          handed to it. test/shaping-measure-leaves-off.test.ts holds the
 *          card's source to that call and walks the three readings;
 *          test/shaping-off-follows-the-machine.test.ts drives a real object
 *          model store from boot through off, running and off again
 * @why the run that switches shaping off is the screen's own, and the print
 *      that follows is not. An operator who measures, is called away and
 *      prints later prints unshaped unless something on the screen still says
 *      so — and a second source for "what is the board running" beside the
 *      board is how the screen went quiet on a machine that was plainly
 *      unshaped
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
 * The board's shaper goes through `boardShaper`, the one reading of it
 * (`board-shaper-has-one-reading`).
 */
export function appliedTo(tool: number, currentTool: number, board: Shaping): Applied {
	const reading = boardShaper(board);
	if (reading === "unreported") return { kind: "unreported" };
	if (tool !== currentTool) return { kind: "not-current" };
	return reading === "off" ? { kind: "none" } : { kind: "shaper", board };
}
