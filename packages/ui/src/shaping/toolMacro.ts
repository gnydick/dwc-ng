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

/* --------------------------------------------- the comment beside the line */

/** One axis as the comment holds it: the measured frequency and damping. */
export type MeasuredAxis = { readonly f: number; readonly zeta: number };

/** What the comment line says. An axis it does not state, or states in a
 *  form this cannot read, is null. `measured` is the date, or null. */
export type ShapingNote = { readonly X: MeasuredAxis | null; readonly Y: MeasuredAxis | null; readonly measured: string | null };

const NO_NOTE: ShapingNote = { X: null, Y: null, measured: null };

/** How the comment line starts. A person may respace it or change its case. */
const NOTE_START = /^\s*;\s*dwc-ng shaping:/i;

/**
 * The comment line SAVE writes beside the `M593` line, or null when there is
 * nothing measured to state.
 *
 * It is what lets the status card's tools table show a tool's measured X and
 * Y from the tpost file alone (Gabe, 2026-12-10, #286: "back in the table
 * should be values written to the tpost file. if you need extra info to
 * populate it, put it in the tpost file as a comment"). A comment, so the
 * firmware runs the file exactly as before.
 *
 * `at` is the measurement's own date. Only a leading `YYYY-MM-DD` is written:
 * anything else is left out, not guessed.
 */
export function shapingNoteLine(measured: { readonly X: MeasuredAxis | null; readonly Y: MeasuredAxis | null } | null, at: string | null): string | null {
	if (measured === null) return null;
	const parts: string[] = [];
	for (const axis of ["X", "Y"] as const) {
		const mode = measured[axis];
		if (mode !== null) parts.push(`${axis} ${mode.f.toFixed(1)}Hz z${mode.zeta.toFixed(3)}`);
	}
	if (parts.length === 0) return null;
	const date = at === null ? null : /^\d{4}-\d{2}-\d{2}/.exec(at)?.[0] ?? null;
	if (date !== null) parts.push(`measured ${date}`);
	return `; dwc-ng shaping: ${parts.join(", ")}`;
}

/**
 * What a comment line says. Total and tolerant: the file is one a person
 * edits, so a line that is not the comment, or is one in a form this cannot
 * read, gives empty axes and never throws.
 */
export function parseShapingNote(line: string): ShapingNote {
	if (!NOTE_START.test(line)) return NO_NOTE;
	const axis = (letter: "X" | "Y"): MeasuredAxis | null => {
		const found = new RegExp(`(?:^|[\\s,:])${letter}\\s+(\\d+(?:\\.\\d+)?)\\s*Hz\\s+z(\\d+(?:\\.\\d+)?)(?=[\\s,]|$)`, "i").exec(line);
		if (found === null) return null;
		const f = Number(found[1]);
		const zeta = Number(found[2]);
		return Number.isFinite(f) && f > 0 && Number.isFinite(zeta) ? { f, zeta } : null;
	};
	return { X: axis("X"), Y: axis("Y"), measured: /\bmeasured\s+(\d{4}-\d{2}-\d{2})(?=[\s,]|$)/i.exec(line)?.[1] ?? null };
}

/** The file's comment line, verbatim, or null. The LAST one, as for the
 *  shaping line: SAVE leaves exactly one, and a hand-made second is read the
 *  way the first is. */
export function findShapingNote(text: string): string | null {
	let found: string | null = null;
	for (const raw of text.split("\n")) {
		if (NOTE_START.test(raw)) found = raw.trim();
	}
	return found;
}

/**
 * What a SAVE does with the file's comment line.
 *
 * @invariant a-save-that-does-not-know-keeps-the-comment
 * @rung 8  illegal state unrepresentable — "write this comment", "there is no
 *          measurement, remove it" and "this page does not know, leave it" are
 *          three arms of one union, and `writeShaping` takes nothing else. No
 *          value of this type says two of them: the `string | null` it
 *          replaces had one null for both "remove" and "do not know". The
 *          switch in `writeShaping` has no default arm, so a fourth arm does
 *          not compile until it is handled
 * @why SAVE built the comment from the tool's measurement as the page held
 *      it. A results file not read yet, one whose read failed and one this
 *      build cannot parse all showed as "no measurement", and SAVE removed a
 *      comment an earlier SAVE had written (#286 review)
 * @note which arm a SAVE passes is decided from the results store's own read
 *       (shaping/store.ts `measurementOf`), in compose/shapingService.ts
 *       `applyShaper`. test/shaping-tpost-table-reads.test.ts walks one SAVE
 *       per way a read can end
 */
export type ShapingNoteWrite =
	/** The measurement is known: this is its comment. Every older one goes. */
	| { readonly kind: "write"; readonly note: string }
	/** The tool is known to have no measurement to state. No comment is left. */
	| { readonly kind: "remove" }
	/** The tool's measurement is not known. The file's comment is not touched. */
	| { readonly kind: "keep" };

/**
 * What SAVE does with the comment for a measurement that IS known: write it,
 * or remove it when no axis has a mode to state. Never `keep`: that is for a
 * measurement nobody could read, and this is handed one.
 */
export function shapingNoteWrite(measured: { readonly X: MeasuredAxis | null; readonly Y: MeasuredAxis | null }, at: string | null): Extract<ShapingNoteWrite, { kind: "write" | "remove" }> {
	const note = shapingNoteLine(measured, at);
	return note === null ? { kind: "remove" } : { kind: "write", note };
}

/**
 * The file as SAVE leaves it: the shaping line replaced or appended
 * (`replaceShapingLine`), and the comment line as `note` says — written
 * directly above the shaping line at its indent with every older one removed,
 * all removed, or left exactly as the file has it.
 *
 * @invariant save-writes-the-line-and-its-comment-in-one-act
 * @rung 6  choke-point — this is the one function that writes the comment,
 *          and it places it from the same "last active M593" answer the
 *          reader uses, after `replaceShapingLine` has made that line.
 *          The service's SAVE calls this and nothing else to build the file
 *          (compose/shapingService.ts `applyShaper`). On `write`, every old
 *          comment line goes before the new one is written, so there is at
 *          most one; `remove` leaves none; `keep` changes the shaping line
 *          alone. test/shaping-tpost-table.test.ts walks replace, append, an
 *          `if` block, CRLF, a stale comment, two, and a kept one
 * @why the table's X and Y come from the comment and its Shaper, F and S from
 *      the line. Written by two calls, a file could keep the comment of the
 *      shaper before this one, and the row would show a measurement beside a
 *      shaper it was not saved with
 * @debt a second writer of `tpost<N>.g` could still write the line without
 *       the comment. Promote with `one-answer-to-which-line-is-the-shaper`:
 *       a type for the file's next text that only this function makes
 */
export function writeShaping(text: string, line: string, note: ShapingNoteWrite): string {
	const replaced = replaceShapingLine(text, line);
	switch (note.kind) {
		case "keep":
			return replaced;
		case "remove": {
			const { rows, eol } = withoutNotes(text, replaced);
			return rows.join(eol);
		}
		case "write": {
			const { rows, eol } = withoutNotes(text, replaced);
			let target = -1;
			for (let i = 0; i < rows.length; i++) {
				const t = rows[i]!.trim();
				if (!t.startsWith(";") && /^M593\b/i.test(t)) target = i;
			}
			// `replaceShapingLine` has just made sure there is one.
			if (target >= 0) rows.splice(target, 0, `${/^\s*/.exec(rows[target]!)?.[0] ?? ""}${note.note}`);
			return rows.join(eol);
		}
	}
}

/** `replaced`'s rows with every comment line of ours gone, and the line
 *  ending `text` uses to put them back together with. */
function withoutNotes(text: string, replaced: string): { rows: string[]; eol: string } {
	return {
		rows: replaced.split(/\r?\n/).filter(row => !NOTE_START.test(row)),
		eol: text.includes("\r\n") ? "\r\n" : "\n",
	};
}

/**
 * What a read of a tool's `tpost<N>.g` came back with.
 *
 * `absent` and `unreadable` are separate on purpose: a tool with no post-select
 * macro is an ordinary machine, and a download that failed is a transfer to
 * retry. Collapsing them would tell an operator to create a file that already
 * exists. `unread` is the state before anybody has asked the card.
 *
 * `note` is the file's comment line (`findShapingNote`), verbatim, and is
 * there only when the file has one.
 */
export type MacroRead =
	| { readonly kind: "unread" }
	| { readonly kind: "reading" }
	| { readonly kind: "line"; readonly line: string; readonly note?: string }
	| { readonly kind: "no-line" }
	| { readonly kind: "absent" }
	| { readonly kind: "unreadable" };

/** What a file's text says, as a read. The one place text becomes a
 *  `MacroRead`: the line and its comment are taken from the same text. */
export function macroReadOf(text: string): Extract<MacroRead, { kind: "line" | "no-line" }> {
	const line = findShapingLine(text);
	if (line === null) return { kind: "no-line" };
	const note = findShapingNote(text);
	return note === null ? { kind: "line", line } : { kind: "line", line, note };
}

/** What one `M593` line sets, as far as its text can be read for certain.
 *  `F` and `S` are the line's own literal parameters. One the line does not
 *  give, or gives as an expression, is null: no default stands in for it. */
export type MacroShaper =
	| { readonly kind: "shaper"; readonly type: string; readonly F: number | null; readonly S: number | null }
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
	return { kind: "shaper", type, F: literalParam(code, "F"), S: literalParam(code, "S") };
}

/** A parameter's value where the line gives it as a plain number, else null:
 *  an expression (`F{global.hz}`) is something this cannot evaluate. */
function literalParam(code: string, letter: "F" | "S"): number | null {
	const found = new RegExp(`\\s${letter}(\\d+(?:\\.\\d+)?)(?=\\s|$)`, "i").exec(code)?.[1];
	return found === undefined ? null : Number(found);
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
	| { readonly kind: "shaper"; readonly type: string; readonly F: number | null; readonly S: number | null }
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

/* ------------------------------------------------------ the table's row */

/**
 * One row of the status card's tools table: what ONE tool's `tpost<N>.g`
 * holds.
 *
 * A row that is not a shaper has no other field. So a file with no shaper, a
 * file not read yet and a file that could not be read have no F, S, X or Y to
 * show, whatever comment the file holds.
 */
export type ToolRow =
	| { readonly kind: "pending" }
	| { readonly kind: "none" }
	| { readonly kind: "unknown" }
	| {
		readonly kind: "shaper";
		readonly type: string;
		readonly F: number | null;
		readonly S: number | null;
		readonly X: MeasuredAxis | null;
		readonly Y: MeasuredAxis | null;
		readonly measured: string | null;
	};

/**
 * A tool's row, from a read of its macro and from nothing else.
 *
 * @invariant a-table-row-comes-from-that-tools-tpost-file
 * @rung 7  sole-constructor by signature — the one parameter is a
 *          `MacroRead`, as for `configuredOf`, and the row's kind IS
 *          `configuredOf`'s answer for the same read, F and S included: this
 *          function adds the comment's axes to the shaper arm, reads no
 *          parameter of the line itself, and decides nothing else.
 *          So the table and the SAVED line cannot say different things of one
 *          file. A results record, the board's shaper and the selected tool
 *          are not a `MacroRead` and cannot be handed in.
 *          test/shaping-tpost-table.test.ts compares the two for every arm
 * @why the table showed a tool's X and Y from its results file and a state
 *      word from this app's record (#286). Gabe, 2026-12-10: "back in the
 *      table should be values written to the tpost file"
 * @limit the card must call this with `svc.macroFor(n)` for the row's own
 *        tool. That is a source assertion in the same test (rung 3)
 */
export function toolRowOf(read: MacroRead): ToolRow {
	const configured = configuredOf(read);
	if (configured.kind !== "shaper" || read.kind !== "line") {
		// `configuredOf` gives a shaper for a `line` read alone; the second
		// test is for the compiler, which cannot see that.
		return configured.kind === "shaper" ? { kind: "unknown" } : configured;
	}
	const note = read.note === undefined ? NO_NOTE : parseShapingNote(read.note);
	return {
		kind: "shaper",
		type: configured.type,
		F: configured.F,
		S: configured.S,
		X: note.X,
		Y: note.Y,
		measured: note.measured,
	};
}
