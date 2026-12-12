/**
 * Lengths the stylesheets DECLARE, read as u-multiples from the source text.
 *
 * There is no DOM in the node suite, so a test about a card's geometry can
 * only read what the sheets say. These are the readers, in one place: they
 * were local to `test/intrinsic-floors.test.ts` until #286 needed the same
 * ones to sum a card's declared content height (`test/shaping-status-fits
 * .test.ts`), and a second copy of a parser is two parsers that must agree.
 *
 * What they can see: `calc(N * var(--u))`, a bare `0`, and a `var(--token)`
 * whose own definition is a u-multiple. Anything else is null, and a caller
 * must treat null as "not declared in u", never as zero.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { appStyles } from "./styles.ts";

export const stripComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** The app's own rules (`appStyles()`), comments removed. */
export const appCss = stripComments(appStyles());

/** `index.css`, comments removed: where the spacing and control tokens live. */
export const indexCss = stripComments(
	readFileSync(fileURLToPath(new URL("../../src/index.css", import.meta.url)), "utf8"),
);

/**
 * `calc(N * var(--u))`, bare `0`, and any `var(--token)` whose own definition in
 * index.css or app.css is a u-multiple. Anything else is null.
 *
 * The token arm is not decoration. #138 turns `.field input`'s `min-width` into
 * `var(--field-input-w)`; a matcher that only understood the literal calc form
 * would silently find nothing to compare against the moment that landed.
 */
export function uMultiple(value: string | null): number | null {
	if (value === null) return null;
	const trimmed = value.trim();
	if (/^0$/.test(trimmed)) return 0;
	const token = /^var\((--[a-z0-9-]+)\)$/.exec(trimmed);
	if (token !== null) {
		const def = new RegExp(`${token[1]}:\\s*calc\\(\\s*([\\d.]+)\\s*\\*\\s*var\\(--u\\)\\s*\\)`)
			.exec(indexCss + appCss);
		return def === null ? null : Number(def[1]);
	}
	const calc = /^calc\(\s*([\d.]+)\s*\*\s*var\(--u\)\s*\)$/.exec(trimmed);
	return calc ? Number(calc[1]) : null;
}

/**
 * The LAST declaration of `prop` in a body, or null if it is not declared.
 *
 * Last, not first, because these bodies are CASCADES: a caller may concatenate
 * every rule that applies to one rendered element, in source order, and at
 * equal specificity the later declaration is the one the browser uses.
 */
export function decl(body: string, prop: string): string | null {
	const all = [...body.matchAll(new RegExp(`(?:^|[;{\\s])${prop}:([^;}]*)`, "g"))];
	return all.length === 0 ? null : all[all.length - 1]![1]!.trim();
}

export interface CssRule {
	readonly selectors: readonly string[];
	readonly body: string;
	/** The at-rule this sits inside, if any — reported so a fault found only
	 *  inside a breakpoint block names the breakpoint. */
	readonly at: string | null;
}

/** Every declaration block in a sheet, in source order, with its at-rule. */
export function cssRules(css: string): CssRule[] {
	const rules: CssRule[] = [];
	const stack: string[] = [];
	let i = 0;
	let start = 0;
	while (i < css.length) {
		const ch = css[i];
		if (ch === "{") {
			const prelude = css.slice(start, i).trim();
			if (prelude.startsWith("@")) {
				stack.push(prelude);
				i += 1;
				start = i;
				continue;
			}
			const end = css.indexOf("}", i);
			if (end === -1) break;
			rules.push({
				selectors: prelude.split(",").map(s => s.trim()).filter(s => s !== ""),
				body: css.slice(i + 1, end),
				at: stack.length === 0 ? null : stack[stack.length - 1]!,
			});
			i = end + 1;
			start = i;
			continue;
		}
		if (ch === "}") {
			stack.pop();
			i += 1;
			start = i;
			continue;
		}
		i += 1;
	}
	return rules;
}

/**
 * The cascade for ONE plain selector: the bodies of every rule outside an
 * at-rule whose selector list names exactly `sel`, joined in source order.
 *
 * Exactly, so `.shp-step` does not pick up `.shp-step > .fb-tool` or
 * `.shp-chip[data-state]`. Rules inside an at-rule are left out: they hold
 * only under a condition this text cannot see.
 */
export function cascadeOf(sel: string, css: string = appCss): string {
	const bodies = cssRules(css).filter(r => r.at === null && r.selectors.includes(sel)).map(r => r.body);
	assert.ok(bodies.length > 0, `no rule names ${sel} on its own`);
	return bodies.join(";");
}

/** The space-separated parts of a value, with a `calc(…)` or `var(…)` kept whole. */
function valueParts(value: string): string[] {
	const parts: string[] = [];
	let depth = 0;
	let current = "";
	for (const ch of value.trim()) {
		if (ch === "(") depth += 1;
		if (ch === ")") depth -= 1;
		if (/\s/.test(ch) && depth === 0) {
			if (current !== "") parts.push(current);
			current = "";
			continue;
		}
		current += ch;
	}
	if (current !== "") parts.push(current);
	return parts;
}

/**
 * The declared u-multiple of `prop` on `sel`. Fails the test when `sel`
 * does not declare it as one: a length this cannot read is not zero.
 */
export function declaredU(sel: string, prop: string): number {
	const u = uMultiple(decl(cascadeOf(sel), prop));
	assert.ok(u !== null, `${sel} must declare ${prop} as a u-multiple`);
	return u!;
}

/**
 * The top and bottom of a `margin` or `padding` SHORTHAND on `sel`, in u.
 * One to four parts, expanded as CSS expands them.
 */
export function declaredBlockSides(sel: string, prop: "margin" | "padding"): { readonly top: number; readonly bottom: number } {
	const value = decl(cascadeOf(sel), prop);
	assert.ok(value !== null, `${sel} must declare the ${prop} shorthand`);
	const parts = valueParts(value!);
	assert.ok(parts.length >= 1 && parts.length <= 4, `${sel} ${prop}: ${value} is not a 1-4 part shorthand`);
	const top = uMultiple(parts[0]!);
	const bottom = uMultiple(parts.length >= 3 ? parts[2]! : parts[0]!);
	assert.ok(top !== null && bottom !== null, `${sel} ${prop}: ${value} must be u-multiples top and bottom`);
	return { top: top!, bottom: bottom! };
}

/**
 * The left and right of a `margin` or `padding` SHORTHAND on `sel`, in u.
 * One to four parts, expanded as CSS expands them.
 */
export function declaredInlineSides(sel: string, prop: "margin" | "padding"): { readonly left: number; readonly right: number } {
	const value = decl(cascadeOf(sel), prop);
	assert.ok(value !== null, `${sel} must declare the ${prop} shorthand`);
	const parts = valueParts(value!);
	assert.ok(parts.length >= 1 && parts.length <= 4, `${sel} ${prop}: ${value} is not a 1-4 part shorthand`);
	const right = uMultiple(parts.length >= 2 ? parts[1]! : parts[0]!);
	const left = uMultiple(parts.length === 4 ? parts[3]! : parts.length >= 2 ? parts[1]! : parts[0]!);
	assert.ok(left !== null && right !== null, `${sel} ${prop}: ${value} must be u-multiples left and right`);
	return { left: left!, right: right! };
}
