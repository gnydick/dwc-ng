/**
 * The app's own rules, as ONE text, in the order the cascade applies them.
 *
 * The rules are in two files since #276: `app.css` is the eager sheet, and
 * `cards/ShapingCards.css` is the Shaping Lab's, which arrives with the Lab's
 * chunk and so comes after it. A test that reads `app.css` alone no longer
 * sees the Lab's 200 rules — and most of the stylesheet tests are scans that
 * hold a rule over EVERY rule (declared floors, media order, input widths).
 * A scan over half the cascade passes for the half it cannot see.
 *
 * So every stylesheet test reads through here, and `test/lazy-bundle.test.ts`
 * fails a test file that opens `app.css` itself.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Relative to `src/`, in cascade order: the eager sheet, then the Lab's. */
export const APP_SHEETS = ["app.css", "cards/ShapingCards.css"] as const;
export type AppSheet = (typeof APP_SHEETS)[number];

/** One sheet's text. For a test about where a rule LIVES, not what it says. */
export function sheetText(sheet: AppSheet): string {
	return readFileSync(fileURLToPath(new URL(`../../src/${sheet}`, import.meta.url)), "utf8");
}

/**
 * Every sheet, joined in cascade order.
 *
 * Joined with a newline and nothing else, so an offset or a line number into
 * this text is past the end of `app.css` exactly when the rule is in the Lab's
 * sheet — `whereInAppStyles` turns one back into a file and a line.
 */
export function appStyles(): string {
	return APP_SHEETS.map(sheetText).join("\n");
}

/** The file and line a 1-based line of `appStyles()` came from. */
export function whereInAppStyles(line: number): string {
	let left = line;
	for (const sheet of APP_SHEETS) {
		const count = sheetText(sheet).split("\n").length;
		if (left <= count) return `${sheet}:${left}`;
		left -= count;
	}
	return `past the end of the stylesheets (line ${line})`;
}
