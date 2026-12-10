/**
 * The per-tool post-select macro: where it lives, and which line in it is the
 * shaper.
 *
 * RepRapFirmware runs `tpost<N>.g` after a tool is picked up, which is where a
 * per-tool `M593` belongs — one shaper per carriage, applied by the firmware
 * every time that carriage is selected. The status card reads it to show what
 * the machine will do on the next toolchange; task G2's Apply card rewrites the
 * same line in the same file.
 *
 * Both halves are pure and live here rather than at either call site, because
 * "which line is the shaper" is exactly the question a reader and a writer must
 * not answer differently: a reader that ignored a commented-out `;M593` while
 * the writer replaced it would show one line and edit another.
 */

/** The one spelling of the path. Two callers, one string. */
export const toolMacroPath = (tool: number): string => `0:/sys/tpost${tool}.g`;

/**
 * The ACTIVE `M593` line, verbatim, or null.
 *
 * "Active" is doing real work here. A tuning macro accumulates commented-out
 * attempts — `;M593 P"zvd" F52 S0.1` above the live one is the normal shape of
 * a file somebody has been iterating in — and a comment is not what the
 * firmware will run. RRF's comment character is `;`, and a line whose first
 * non-blank character is one is a comment in its entirety.
 *
 * The LAST match wins, for the same reason the firmware ends up with it: the
 * file is executed top to bottom, so a second `M593` overrides the first.
 */
export function findShapingLine(text: string): string | null {
	let found: string | null = null;
	for (const raw of text.split("\n")) {
		const line = raw.trim();
		if (line.startsWith(";")) continue;
		// Word-boundary anchored at the start: `M5931` is a different code, and
		// a bare `M593` with no parameters is a REPORT rather than a setting —
		// still the active shaping line as far as reading the file goes, but it
		// is matched deliberately rather than by accident.
		if (/^M593\b/i.test(line)) found = line;
	}
	return found;
}

/**
 * The same file with its shaping line replaced, or the line appended if it had
 * none.
 *
 * The exact counterpart of `findShapingLine`, and here beside it for the reason
 * the file header already gives: "which line is the shaper" must have ONE
 * answer. A reader that skipped a commented-out `;M593` while a writer replaced
 * it would show the operator one line and edit another.
 *
 * Three things it preserves, each because losing it damages a file somebody
 * hand-wrote:
 *
 *  - the line's INDENTATION, since `tpost` macros are often written inside
 *    `if` blocks and a de-indented line changes which branch it belongs to;
 *  - the file's LINE ENDINGS, because these files are edited on Windows as
 *    often as not and rewriting CRLF as LF turns a one-line change into a
 *    whole-file diff (and the reverse leaves a file RRF still runs but nobody
 *    can review);
 *  - every OTHER line verbatim, comments included — a tuning macro's
 *    commented-out attempts are its history.
 *
 * @invariant one-answer-to-which-line-is-the-shaper
 * @rung 6  choke-point — `findShapingLine` and this share the "last
 *          non-comment M593 wins" rule in one module, and it is the only route
 *          by which the UI edits a tool macro. A second writer elsewhere could
 *          still disagree; there is none, and a test pins the pair against the
 *          same fixtures
 * @why reader and writer disagreeing does not throw — it shows the operator one
 *      line and edits another. A reader that skipped a commented-out `;M593`
 *      the writer replaced would report the macro's shaper correctly and then
 *      leave the file with the real setting untouched and a comment rewritten,
 *      so the screen and the file that RRF actually runs drift apart silently
 */
export function replaceShapingLine(text: string, line: string): string {
	const crlf = text.includes("\r\n");
	const rows = text.split(/\r?\n/);
	// The LAST active one, matching the reader exactly — the firmware runs the
	// file top to bottom, so a later M593 is the one that takes effect.
	let target = -1;
	for (let i = 0; i < rows.length; i++) {
		const t = rows[i]!.trim();
		if (t.startsWith(";")) continue;
		if (/^M593\b/i.test(t)) target = i;
	}
	if (target < 0) {
		// No shaping line to replace. Append rather than prepend: appending puts
		// it last, which is what makes it the active one under the very rule
		// this module reads by.
		const out = [...rows];
		// A file that already ends in a newline splits to a trailing "", and
		// writing into that slot keeps exactly one terminator rather than two.
		if (out.length > 0 && out[out.length - 1] === "") out[out.length - 1] = line;
		else out.push(line);
		out.push("");
		return out.join(crlf ? "\r\n" : "\n");
	}
	const indent = /^\s*/.exec(rows[target]!)?.[0] ?? "";
	rows[target] = `${indent}${line}`;
	return rows.join(crlf ? "\r\n" : "\n");
}

/**
 * What a read of a tool's `tpost<N>.g` came back with.
 *
 * `absent` and `unreadable` are separate on purpose: a tool with no post-select
 * macro is an ordinary machine, and a download that failed is a transfer to
 * retry. Collapsing them would tell an operator to create a file that already
 * exists. `unread` is the state before anybody has asked the card.
 */
export type MacroRead =
	| { readonly kind: "unread" }
	| { readonly kind: "reading" }
	| { readonly kind: "line"; readonly line: string }
	| { readonly kind: "no-line" }
	| { readonly kind: "absent" }
	| { readonly kind: "unreadable" };

/** What one `M593` line sets, as far as its text can be read for certain. */
export type MacroShaper =
	| { readonly kind: "shaper"; readonly type: string; readonly F: number | null }
	| { readonly kind: "off" }
	| { readonly kind: "unknown" };

/** RRF's shaper types on both supported lines (reference/duet-gcode.md, M593). */
const SHAPER_TYPES: readonly string[] = ["zvd", "zvdd", "zvddd", "mzv", "ei2", "ei3", "custom"];

/**
 * The shaper an `M593` line sets.
 *
 * Only a LITERAL type is read: `P"zvd"`. A line with no `P`, a `P` that is an
 * expression, or a type RRF does not have is `unknown` — the file sets
 * something, and this cannot say what. `unknown` is never folded into "off":
 * "no shaper" is a statement about the machine's next toolchange, and it is
 * made only for `P"none"`.
 */
export function shaperOfLine(line: string): MacroShaper {
	// RRF's comment character ends the command; nothing after it is a parameter.
	const code = line.split(";")[0]!;
	const type = /\bP"([^"]*)"/i.exec(code)?.[1]?.toLowerCase();
	if (type === undefined) return { kind: "unknown" };
	if (type === "none") return { kind: "off" };
	if (!SHAPER_TYPES.includes(type)) return { kind: "unknown" };
	const f = /\sF(\d+(?:\.\d+)?)(?=\s|$)/i.exec(code)?.[1];
	return { kind: "shaper", type, F: f === undefined ? null : Number(f) };
}

/**
 * The shaper CONFIGURED for a tool: what its `tpost<N>.g` sets.
 *
 * The owner's word (Gabe, 2026-12-09: "applied is the current setting,
 * configured is when it is written to tpost"). `pending` until the file has
 * been read; `unknown` when it could not be read, or its line could not.
 */
export type Configured =
	| { readonly kind: "pending" }
	| { readonly kind: "none" }
	| { readonly kind: "shaper"; readonly type: string; readonly F: number | null }
	| { readonly kind: "unknown" };

/**
 * What is configured, from a read of the tool's macro and from nothing else.
 *
 * @invariant configured-comes-from-the-tpost-file
 * @rung 7  sole-constructor by signature — the one parameter is a `MacroRead`,
 *          and the service's read of `tpost<N>.g` is the only thing that makes
 *          one (compose/shapingService.ts `checkMacro`). A tool's results
 *          record is a `ShaperSpec`, which is not a `MacroRead`, so it cannot
 *          be handed in. The status card's SAVED line (shaping/copy.ts
 *          `savedText`, `savedTone`) takes the `Configured` this returns.
 *          test/shaping-applied-configured.test.ts walks every arm
 * @why the screen said "applied" from the results file's record (#286). That
 *      record is this app's note of what it once did. A file edited by hand, a
 *      write the card did not keep, or a record a Measure left standing made
 *      the screen state a shaper that the macro did not hold
 * @limit the line read is the module's one answer to "which line is the
 *        shaper": the last active `M593`. A line inside an `if` block reads as
 *        configured although the firmware may not run it
 */
export function configuredOf(read: MacroRead): Configured {
	switch (read.kind) {
		case "unread":
		case "reading":
			return { kind: "pending" };
		case "no-line":
		case "absent":
			return { kind: "none" };
		case "unreadable":
			return { kind: "unknown" };
		case "line": {
			const shaper = shaperOfLine(read.line);
			return shaper.kind === "off" ? { kind: "none" } : shaper;
		}
		default: {
			const unhandled: never = read;
			throw new Error(`unknown macro read: ${String((unhandled as { kind: unknown }).kind)}`);
		}
	}
}
