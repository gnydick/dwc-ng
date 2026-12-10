/**
 * What a source fence needs to read a tree: every TypeScript file under a
 * directory, and whether a line is commentary.
 *
 * Shared so a fence states only its own rule. test/clock-fence.test.ts and
 * test/sole-construction.test.ts each still carry their own copy of the walk
 * from before this file existed.
 */
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/** Every .ts and .tsx file under `dir`, recursively, as full paths. */
export function sourceFiles(dir: string): string[] {
	const out: string[] = [];
	for (const name of readdirSync(dir)) {
		const full = join(dir, name);
		if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
		else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(full);
	}
	return out;
}

/**
 * A line that is a comment from its first character. A comment naming a
 * pattern is prose about it, not a use of it.
 *
 * Line-based on purpose, and that is a known limit: a trailing comment after
 * code is read as code (a false alarm, never a miss), and a block-comment line
 * with no leading `*` is read as code too.
 */
export function isCommentary(line: string): boolean {
	const t = line.trimStart();
	return t.startsWith("//") || t.startsWith("*") || t.startsWith("/*");
}
