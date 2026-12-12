/**
 * Who may end a session (invariant `connector/hidden-tab-stays-connected`,
 * declared in src/pageSession.ts).
 *
 * Rule: hanging up is an operation on `SessionOwner`, not on `Connector`. The
 * app shares a `Connector` with every card through its context, so a card, a
 * service or a store that tries to disconnect does not compile. The handle
 * that can is held by the composition root (ui/src/App.tsx) and handed to the
 * page-lifecycle handler, and nowhere else.
 *
 * Two layers, and what each can see:
 *  - the compiler: the `@ts-expect-error` below fails the typecheck the day
 *    `Connector` regains `disconnect`. The typecheck runs at push to main
 *    (tools/tier-merge.mjs) and in the ui build, not at commit.
 *  - a line scan: a cast is the one way round a type, and to cast you must
 *    name the type. So the name `SessionOwner` may appear in the app only
 *    where the handle legitimately lives. Not seen: a cast through `any`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createStubConnector } from "../src/stubConnector.ts";
import { createConnector } from "../src/createConnector.ts";
import type { Connector, SessionOwner } from "../src/types.ts";
import { sourceFiles, isCommentary } from "./sourceWalk.ts";

const UI_SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "ui", "src");

/** The app modules that may name the hang-up handle, and why each does. */
const HOLDERS: ReadonlyMap<string, string> = new Map([
	["App.tsx", "the composition root: creates the connector and owns its session"],
	["dev/writeGuard.ts", "wraps the owner for App.tsx and must hand an owner back"],
]);

/** The rule, as a pure predicate over one ui/src file's path and text. */
function ownerNameViolations(rel: string, text: string): string[] {
	if (HOLDERS.has(rel)) return [];
	const out: string[] = [];
	text.split("\n").forEach((line, i) => {
		if (isCommentary(line)) return;
		if (/\bSessionOwner\b/.test(line)) out.push(`${rel}:${i + 1}: names the hang-up handle — ${line.trim()}`);
	});
	return out;
}

test("the factory hands out the owner, and the owner can hang up", async () => {
	const owner: SessionOwner = createConnector({ transport: "rr", baseUrl: "", password: "" }, {});
	assert.equal(typeof owner.disconnect, "function");
	// The same object, seen as what the app shares.
	const shared: Connector = owner;
	assert.equal(shared.status, "disconnected");
});

test("red check: the connector the app shares cannot hang up", async () => {
	const shared: Connector = createStubConnector(() => undefined);
	let reached = false;
	try {
		// The shape of what a card would write. It must not compile — tsc
		// fails on this directive the day the line below becomes legal.
		// @ts-expect-error a shared Connector has no disconnect
		await shared.disconnect();
		reached = true;
	} catch { /* at run time the stub has no such method either */ }
	assert.equal(reached, false, "the stub the Card Lab shares must not be able to hang up at run time either");
});

test("in the app, only the composition root and its guard name the hang-up handle", () => {
	const offenders: string[] = [];
	let scanned = 0;
	const seen = new Set<string>();
	for (const file of sourceFiles(UI_SRC)) {
		scanned++;
		const rel = relative(UI_SRC, file).replaceAll("\\", "/");
		const text = readFileSync(file, "utf8");
		if (HOLDERS.has(rel) && /\bSessionOwner\b/.test(text)) seen.add(rel);
		offenders.push(...ownerNameViolations(rel, text));
	}
	// A walk that found nothing would pass vacuously.
	assert.ok(scanned >= 100, `expected ui/src to be walked, scanned ${scanned} files`);
	assert.deepEqual(offenders, [], `only App.tsx may hold the handle that ends a session:\n${offenders.join("\n")}`);
	// An exemption nobody uses is an open door with no reason behind it.
	assert.deepEqual([...seen].sort(), [...HOLDERS.keys()].sort(), "every listed holder must really name the handle");
});

test("red check: a cast to the owner is rejected anywhere else in the app", () => {
	const cast = "\t\tvoid (app.connector as SessionOwner).disconnect();\n";
	for (const rel of ["cards/SomethingNew.tsx", "compose/services.ts", "shell/Shell.tsx"]) {
		const found = ownerNameViolations(rel, cast);
		assert.equal(found.length, 1, `${rel} must be rejected, got ${JSON.stringify(found)}`);
	}
	assert.deepEqual(ownerNameViolations("App.tsx", cast), [], "the composition root may name it");
	assert.deepEqual(ownerNameViolations("cards/X.tsx", "\t// App.tsx keeps the SessionOwner\n"), [], "prose is not a use");
	assert.deepEqual(ownerNameViolations("cards/X.tsx", "\tconst c: Connector = app.connector;\n"), []);
});
