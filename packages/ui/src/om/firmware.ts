/**
 * Which firmware line the connected board runs.
 *
 * dwc-ng supports two pinned RepRapFirmware lines at once, 3.6.3 and 3.7.1
 * (.claude/rules/reference-material.md), and they disagree about where parts of
 * the object model live and what some codes take. Anything that has to behave
 * differently on the two asks HERE, so "which firmware is this" has one answer
 * and one way of being unknown.
 *
 * IN om/ AND NOT IN A FEATURE: the question is about the board, not about the
 * accelerometer that happened to need it first.
 */
import type { ObjectModel } from "./types.ts";

/**
 * A firmware line: exactly the two pinned RRF lines, 3.6.x and 3.7.x
 * (.claude/rules/reference-material.md). Any other version (3.5, 3.8, 4.x) is
 * no line at all, so no form is guessed for it.
 */
export type FirmwareLine = "3.6" | "3.7";

/**
 * The connected board's firmware line, or null when the board has not said.
 *
 * @invariant firmware-line-comes-from-the-reported-version
 * @rung 6  choke-point — this is the only reader of `boards[0].firmwareVersion`
 *          that turns it into a line, and it has exactly one source: the main
 *          board's own report. Null is the answer for no boards, no version, a
 *          version that does not start with major.minor digits, and any version outside
 *          the two pinned lines; there is no fallback
 *          line, so a consumer cannot be handed a default it did not ask for
 * @why the alternative is inferring the line from which keys the object model
 *      happens to carry. A model mid-sync, or one holding a stale key, would
 *      then select a G-code form the board refuses — `M955 P20.0` on 3.7.1 is
 *      "parameter 'P' too high" — or, worse, one it accepts and reads
 *      differently
 * @debt promotion: nothing stops a second module reading `firmwareVersion` and
 *       comparing strings itself. A source-scanning test that fences the field
 *       name to this file (as test/shaping-motion-fence.test.ts does for
 *       `sendCode`) would make this rung 7 in effect
 */
export function firmwareLineOf(om: Pick<ObjectModel, "boards">): FirmwareLine | null {
	// First item = the main board (reference/objectmodel/src/ObjectModel.ts).
	const reported: unknown = om.boards[0]?.firmwareVersion;
	if (typeof reported !== "string") return null;
	const m = /^(\d+)\.(\d+)(?:\D|$)/.exec(reported.trim());
	if (m === null) return null;
	// Each pinned line is named; nothing else is a line. No "else this one":
	// Gabe, 2026-12-08, rejected de facto else branches, and a guessed form for
	// an unpinned firmware is exactly the wrong-G-code failure this file exists
	// to prevent.
	switch (`${m[1]}.${m[2]}`) {
		case "3.6": return "3.6";
		case "3.7": return "3.7";
		default: return null;
	}
}

/** The version text the main board reported, or "" when it reported none —
 *  for a message that has to say what was seen. */
export function reportedFirmware(om: Pick<ObjectModel, "boards">): string {
	const reported: unknown = om.boards[0]?.firmwareVersion;
	return typeof reported === "string" ? reported.trim() : "";
}
