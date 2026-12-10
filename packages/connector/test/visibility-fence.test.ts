/**
 * The visibility fence (invariant `connector/hidden-tab-stays-connected`,
 * declared in src/pageSession.ts).
 *
 * Rule: no module in the connector or the app observes whether the page is
 * visible. A tab that is only in the background stays connected (GIT_232), and
 * the one way to break that is code that learns the tab is hidden and then
 * hangs up — so nothing gets to learn it.
 *
 * Why the whole of both trees, and not "modules that can reach a Connector".
 * The app hands its connector to every card through one context, so which
 * modules can reach it is not something a line scan can decide. Today nothing
 * in either tree observes visibility at all, so the wider rule costs nothing.
 * A module that one day has an honest use for it (pausing a paint loop, say)
 * meets this fence, and the exemption is then a decision somebody makes rather
 * than a thing that slipped in.
 *
 * In the shape of test/clock-fence.test.ts: the rule is a pure predicate over
 * (path, source), so the red checks feed it offending source that is not on
 * disk and prove it bites.
 *
 * Known gaps, named rather than left to be found. This is a line scan, so:
 * a visibility read through an alias (`const d = document; d.hidden`) is not
 * seen; an event name assembled from pieces is not seen; and `blur`, `focus`,
 * `freeze` and `resume` are not fenced, because input fields use the first two
 * honestly and nobody has ruled on a frozen page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { sourceFiles, isCommentary } from "./sourceWalk.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
/** Every tree whose code can hold a Connector: the transport, and the app. */
const TREES: ReadonlyArray<readonly [label: string, dir: string, atLeast: number]> = [
	["connector/src", join(HERE, "..", "src"), 12],
	["ui/src", join(HERE, "..", "..", "ui", "src"), 100],
];

interface Rule {
	readonly name: string;
	readonly pattern: RegExp;
	readonly why: string;
}

const RULES: readonly Rule[] = [
	{
		name: "visibility event",
		// Unanchored: also the prefixed event and the `on…` handler property.
		pattern: /visibilitychange/i,
		why: "a handler for it is the first half of hanging up on a background tab",
	},
	{
		name: "visibility state read",
		pattern: /\b(webkit|moz|ms)?[vV]isibilityState\b/,
		why: "reading the state on a timer is the same observation without the event",
	},
	{
		name: "document.hidden read",
		pattern: /\bdocument\s*\.\s*(hidden|webkitHidden|mozHidden|msHidden)\b/,
		why: "the older spelling of the same read",
	},
];

/** The rule, as a pure predicate over one file's path and text. */
function fenceViolations(rel: string, text: string): string[] {
	const out: string[] = [];
	text.split("\n").forEach((line, i) => {
		if (isCommentary(line)) return;
		for (const rule of RULES) {
			if (rule.pattern.test(line)) out.push(`${rel}:${i + 1}: ${rule.name} — ${line.trim()}`);
		}
	});
	return out;
}

test("no module in the connector or the app observes page visibility", () => {
	const offenders: string[] = [];
	for (const [label, dir, atLeast] of TREES) {
		let scanned = 0;
		for (const file of sourceFiles(dir)) {
			scanned++;
			const rel = `${label}/${relative(dir, file).replaceAll("\\", "/")}`;
			offenders.push(...fenceViolations(rel, readFileSync(file, "utf8")));
		}
		// A walk that found nothing would pass every rule vacuously.
		assert.ok(scanned >= atLeast, `expected ${label} to be walked, scanned ${scanned} files`);
	}
	assert.deepEqual(offenders, [],
		`a background tab stays connected (GIT_232), so nothing may observe visibility:\n${offenders.join("\n")}`);
});

// ---- red checks: prove the rule bites on source that is not on disk ----

test("red check: the handler GIT_232 removed is rejected, in any file of either tree", () => {
	// The shape of what GIT_110 installed: hang up when the tab is hidden.
	const removed = [
		"\thost.document.addEventListener(\"visibilitychange\", () => {",
		"\t\tif (host.document.visibilityState === \"hidden\") void connector.disconnect();",
		"\t});",
		"",
	].join("\n");
	for (const rel of ["connector/src/pageSession.ts", "ui/src/App.tsx", "ui/src/cards/SomethingNew.tsx", "ui/src/nested/deep.ts"]) {
		const found = fenceViolations(rel, removed);
		assert.equal(found.length, 2, `${rel} must be rejected twice, got ${JSON.stringify(found)}`);
		assert.match(found[0]!, /visibility event/);
		assert.match(found[1]!, /visibility state read/);
	}
});

test("red check: every banned form is caught, and what the handler does use is not", () => {
	const bad: readonly string[] = [
		"\tdocument.addEventListener(\"visibilitychange\", onChange);\n",
		"\tdocument.addEventListener('webkitvisibilitychange', onChange);\n",
		"\tdocument.onvisibilitychange = onChange;\n",
		"\tconst away = document.visibilityState !== \"visible\";\n",
		"\tconst away = doc.webkitVisibilityState === \"hidden\";\n",
		"\tif (document.hidden) void connector.disconnect();\n",
		"\tif (document . webkitHidden) pause();\n",
	];
	for (const line of bad) {
		assert.ok(fenceViolations("ui/src/x.ts", line).length >= 1, `not rejected: ${line.trim()}`);
	}
	const good: readonly string[] = [
		"\thost.addEventListener(\"pagehide\", hide);\n",
		"\thost.addEventListener(\"pageshow\", show);\n",
		// Names the app really uses that merely contain the words.
		"\t\t.filter(([id]) => !screens.hidden.includes(id))\n",
		"\tconst pickedHidden = (): boolean => resolved().hidden;\n",
		"\t\t\tel.style.visibility = \"hidden\";\n",
	];
	for (const line of good) {
		assert.deepEqual(fenceViolations("ui/src/x.ts", line), [], `wrongly rejected: ${line.trim()}`);
	}
});

test("red check: commentary about visibility is prose, not an observation of it", () => {
	assert.deepEqual(fenceViolations("connector/src/pageSession.ts", " * NOT `visibilitychange` (GIT_232; Gabe, 2026-12-07). A tab that is merely\n"), []);
	assert.deepEqual(fenceViolations("ui/src/App.tsx", "\t// events fire, and why `beforeunload` and `visibilitychange` are not\n"), []);
});

test("every rule says why it exists", () => {
	for (const rule of RULES) assert.ok(rule.why.length > 20, `${rule.name} needs a reason`);
});
