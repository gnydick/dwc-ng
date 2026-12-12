/**
 * Where the travel acceleration is read from, per firmware line (GIT_250).
 *
 * 3.6 keeps it at `move.travelAcceleration`. 3.7 made that field obsolete and
 * reports it per motion system; Gabe, 2026-12-09: "everything deprecated and
 * replaced in 3.7 should get the new version". So on 3.7 the obsolete field is
 * never read, not even when the new one is missing.
 *
 * Every case carries BOTH homes with different numbers, so a reader that took
 * the wrong one — or fell back to the other — returns a number this file does
 * not expect instead of passing by coincidence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { conformModelKey, emptyModel, type ObjectModel } from "../src/om/types.ts";
import { createOmStore } from "../src/om/store.ts";
import { Preconditions, travelAcceleration } from "../src/shaping/preconditions.ts";
import { config, modelWith, NOW, targetOn } from "./helpers/shapingMachine.ts";

const OLD_HOME = 1111;
const NEW_HOME = 5000;

/** A model reporting `version`, with `move` as the board served it. */
function modelAt(version: unknown, move: Record<string, unknown>): ObjectModel {
	const m = emptyModel();
	m.boards = [{ firmwareVersion: version } as never];
	Object.assign(m.move as unknown as Record<string, unknown>, move);
	return m;
}

const both = { travelAcceleration: OLD_HOME, motionSystems: [{ travelAcceleration: NEW_HOME }] };

test("3.6 reads move.travelAcceleration, and ignores a motionSystems list", () => {
	assert.equal(travelAcceleration(modelAt("3.6.3", both)), OLD_HOME);
	assert.equal(travelAcceleration(modelAt("3.6.3", { travelAcceleration: OLD_HOME })), OLD_HOME);
});

test("3.7 reads move.motionSystems[0].travelAcceleration, not the obsolete field", () => {
	assert.equal(travelAcceleration(modelAt("3.7.1", both)), NEW_HOME);
});

test("3.7 with the new field missing is null: the obsolete field is not a fallback", () => {
	const missing: Record<string, unknown>[] = [
		{ travelAcceleration: OLD_HOME },
		{ travelAcceleration: OLD_HOME, motionSystems: [] },
		{ travelAcceleration: OLD_HOME, motionSystems: [null] },
		{ travelAcceleration: OLD_HOME, motionSystems: [{}] },
		{ travelAcceleration: OLD_HOME, motionSystems: [{ travelAcceleration: "fast" }] },
		{ travelAcceleration: OLD_HOME, motionSystems: [{ travelAcceleration: 0 }] },
		{ travelAcceleration: OLD_HOME, motionSystems: "none" },
		// Only a SECOND motion system reports one: element 0 is the one read.
		{ travelAcceleration: OLD_HOME, motionSystems: [{}, { travelAcceleration: NEW_HOME }] },
	];
	for (const move of missing) {
		assert.equal(travelAcceleration(modelAt("3.7.1", move)), null, JSON.stringify(move));
	}
});

test("an unknown firmware line reads neither home", () => {
	for (const version of ["3.5.4", "3.8.0", "", undefined, 37]) {
		assert.equal(travelAcceleration(modelAt(version, both)), null, String(version));
	}
	const noBoard = emptyModel();
	Object.assign(noBoard.move as unknown as Record<string, unknown>, both);
	assert.equal(travelAcceleration(noBoard), null);
});

test("Preconditions.read carries the line's own reading, and null when the line's home is empty", () => {
	for (const firmware of ["3.6.3", "3.7.1"] as const) {
		const absent = modelWith({ firmware, travelAcceleration: undefined });
		const none = Preconditions.read(absent, config(), targetOn(absent), NOW);
		assert.equal(none.ok, true, firmware);
		if (none.ok) assert.equal(none.pre.travelAccel, null, firmware);
		// Positive control: the same fixture with the reading present carries it.
		const present = modelWith({ firmware, travelAcceleration: 4321 });
		const some = Preconditions.read(present, config(), targetOn(present), NOW);
		assert.equal(some.ok, true, firmware);
		if (some.ok) assert.equal(some.pre.travelAccel, 4321, firmware);
	}
});

// --- the parse ---------------------------------------------------------------

const moveOf = (value: unknown): Record<string, unknown> => {
	const conformed = conformModelKey("move", value);
	assert.ok(conformed.ok);
	return (conformed as { value: Record<string, unknown> }).value;
};

test("the move parse keeps motionSystems, and does not invent one a board did not send", () => {
	assert.ok(!("motionSystems" in moveOf({ axes: [], extruders: [], travelAcceleration: 8000 })),
		"a 3.6 move has no motionSystems and must not be given one");
	const kept = moveOf({ axes: [], extruders: [], motionSystems: [{ travelAcceleration: 6000, workplaceNumber: 2 }] });
	assert.deepEqual(kept.motionSystems, [{ travelAcceleration: 6000, workplaceNumber: 2 }]);
});

test("the move parse turns a malformed motion system reading into null, never a number", () => {
	const systems = moveOf({ motionSystems: [{ travelAcceleration: "fast" }, {}, null, 7] }).motionSystems;
	assert.deepEqual(systems, [{ travelAcceleration: null }, { travelAcceleration: null }, null, null]);
	assert.ok(!("motionSystems" in moveOf({ motionSystems: "none" })), "a non-list is dropped, not kept as rubbish");
});

// --- the store routes ---------------------------------------------------------

test("a live patch that omits travelAcceleration leaves the 3.7 reading in place", () => {
	const store = createOmStore({ machineStore: () => null });
	store.events.onModelKey!("boards", [{ firmwareVersion: "3.7.1" }]);
	store.events.onModelKey!("move", { axes: [], extruders: [], ...both });
	assert.equal(travelAcceleration(store.om), NEW_HOME);
	// The live projection carries only the live fields of a motion system.
	store.events.onModelPatch!({ move: { motionSystems: [{ currentTool: 1, userPosition: [1, 2, 3] }] } });
	assert.equal(travelAcceleration(store.om), NEW_HOME);
	// And the wholesale refetch after an M204 replaces it.
	store.events.onModelKey!("move", {
		axes: [], extruders: [], travelAcceleration: OLD_HOME, motionSystems: [{ travelAcceleration: 7000 }],
	});
	assert.equal(travelAcceleration(store.om), 7000);
});

// --- one reader ---------------------------------------------------------------

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
/** The parse and the reader: the only two modules that may touch either home. */
const ALLOWED = new Set(["om/types.ts", "shaping/preconditions.ts"]);

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return sourceFiles(path);
		return /\.tsx?$/.test(entry.name) ? [path] : [];
	});
}

/** A property READ of either home, on a line that is not a comment. */
const READ = /(\.|\[["'])(travelAcceleration|motionSystems)\b/;
const isComment = (line: string): boolean => /^\s*(\/\/|\/?\*)/.test(line);

function readsOutsideTheReader(files: ReadonlyMap<string, string>): string[] {
	const offenders: string[] = [];
	for (const [name, text] of files) {
		if (ALLOWED.has(name)) continue;
		text.split("\n").forEach((line, i) => {
			if (!isComment(line) && READ.test(line)) offenders.push(`${name}:${i + 1}  ${line.trim()}`);
		});
	}
	return offenders;
}

test("no module but the parse and the one reader reads either travel acceleration home", () => {
	const files = new Map(sourceFiles(SRC).map((path) =>
		[relative(SRC, path).replaceAll("\\", "/"), readFileSync(path, "utf8")] as const));
	assert.ok(files.has("om/types.ts") && files.has("shaping/preconditions.ts"), "the allowed files exist under these names");
	assert.deepEqual(readsOutsideTheReader(files), []);
	// Positive control: the scan does find a read when one is there.
	const planted = new Map([["cards/Planted.tsx",
		"const a = props.om.move.travelAcceleration;\nconst b = om.move.motionSystems[0];\n// om.move.travelAcceleration\n"]]);
	assert.equal(readsOutsideTheReader(planted).length, 2);
});
