/**
 * Which heaters are the bed's and the chamber's, on each pinned firmware line
 * (GIT_240).
 *
 * RRF 3.7.0 replaced `heat.bedHeaters` / `heat.chamberHeaters` (one heater per
 * slot, -1 for none) with `heat.bedHeaterMapping` / `heat.chamberHeaterMapping`
 * (a list of heaters per slot). `bedChamberHeatersOf` is the one reader of all
 * four, chosen by the firmware line the board REPORTS, never by which of the
 * four the model happens to carry.
 *
 * The cards are JSX and cannot be mounted under node:test (see
 * machine-card.test.ts), so each card's heater list is tested through the pure
 * function it renders: `heaterSeries` for Temperatures and Settings (heater
 * colours), `bedControlRows` for Tools & heaters.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import {
	bedChamberHeatersOf, bedChamberNotice, bedControlRows, bedName, type BedChamberHeaters,
} from "../src/om/bedChamberHeaters.ts";
import { heaterSeries, BED_COLOR, CHAMBER_COLOR, TOOL_COLORS } from "../src/om/heaterSeries.ts";
import { conformModelKey, emptyModel } from "../src/om/types.ts";
import type { Heater, Tool } from "../src/om/types.ts";

const heater = (): Heater => ({ active: 0, standby: 0, current: 20, max: 300, state: "off" });
const tool = (number: number, name: string, heaters: number[]): Tool =>
	({ number, name, heaters, filamentExtruder: -1, active: [], standby: [], state: "off" });

/** A board model: what the main board reports, and its heat subtree. */
const machine = (firmwareVersion: string | null, heat: Record<string, unknown>) => ({
	boards: firmwareVersion === null ? [] : [{ firmwareVersion }],
	heat: { heaters: [], ...heat },
}) as never;

/** `heat` as RRF 3.6.3 serves it: flat arrays, padded with -1, no mapping. */
const HEAT_36 = { bedHeaters: [0, -1, -1, -1], chamberHeaters: [-1, -1, -1, -1] };
/** `heat` as the real 3.7.1 printer serves it over DSF: BOTH shapes present. */
const HEAT_37_DSF = { bedHeaters: [0, -1, -1, -1], chamberHeaters: [-1, -1, -1, -1], bedHeaterMapping: [[0]], chamberHeaterMapping: [] };
/** `heat` as 3.7.1 serves it over rr_model without the `o` flag: mapping only. */
const HEAT_37_RR = { bedHeaterMapping: [[0]], chamberHeaterMapping: [] };

// --- the accessor, per line ---------------------------------------------------

test("3.6: beds and chambers come from bedHeaters / chamberHeaters, -1 slots dropped", () => {
	const r = bedChamberHeatersOf(machine("3.6.3", { bedHeaters: [0, -1, 5], chamberHeaters: [-1, 3] }));
	assert.equal(r.known, true);
	assert.ok(r.known);
	assert.equal(r.line, "3.6");
	assert.deepEqual(r.beds, [{ slot: 0, heater: 0 }, { slot: 2, heater: 5 }]);
	assert.deepEqual(r.chambers, [{ slot: 1, heater: 3 }]);
});

test("3.7: beds and chambers come from the mappings", () => {
	const r = bedChamberHeatersOf(machine("3.7.1", HEAT_37_RR));
	assert.ok(r.known);
	assert.equal(r.line, "3.7");
	assert.deepEqual(r.beds, [{ slot: 0, heater: 0 }]);
	assert.deepEqual(r.chambers, []);
});

test("3.7: a bed slot mapped to several heaters yields every one of them", () => {
	const r = bedChamberHeatersOf(machine("3.7.1", { bedHeaterMapping: [[0, 1, 2], [], [6]], chamberHeaterMapping: [[4, 5]] }));
	assert.ok(r.known);
	assert.deepEqual(r.beds, [
		{ slot: 0, heater: 0 }, { slot: 0, heater: 1 }, { slot: 0, heater: 2 },
		{ slot: 2, heater: 6 },
	]);
	assert.deepEqual(r.chambers, [{ slot: 0, heater: 4 }, { slot: 0, heater: 5 }]);
});

test("3.7: an empty chamber mapping is no chamber heaters, not a fallback to chamberHeaters", () => {
	// The DSF model on 3.7.1 still carries the obsolete flat arrays. A stale
	// chamberHeaters entry must not become a chamber the mapping says is absent.
	const r = bedChamberHeatersOf(machine("3.7.1", { bedHeaters: [3], chamberHeaters: [2], bedHeaterMapping: [], chamberHeaterMapping: [] }));
	assert.ok(r.known);
	assert.deepEqual(r.beds, []);
	assert.deepEqual(r.chambers, []);
});

test("3.7: mapping wins when the flat arrays disagree with it", () => {
	const r = bedChamberHeatersOf(machine("3.7.1", { bedHeaters: [9, -1], chamberHeaters: [-1], bedHeaterMapping: [[0]], chamberHeaterMapping: [] }));
	assert.ok(r.known);
	assert.deepEqual(r.beds, [{ slot: 0, heater: 0 }]);
});

test("3.7: a model with no mapping at all has no beds (the flat arrays are never read)", () => {
	const r = bedChamberHeatersOf(machine("3.7.1", { bedHeaters: [0], chamberHeaters: [1] }));
	assert.ok(r.known);
	assert.deepEqual(r.beds, []);
	assert.deepEqual(r.chambers, []);
});

test("3.6: a mapping in the model is never read", () => {
	const r = bedChamberHeatersOf(machine("3.6.3", { bedHeaters: [0], chamberHeaters: [], bedHeaterMapping: [[7]], chamberHeaterMapping: [[8]] }));
	assert.ok(r.known);
	assert.deepEqual(r.beds, [{ slot: 0, heater: 0 }]);
	assert.deepEqual(r.chambers, []);
});

test("unknown firmware: no beds, no chambers, and the reported text is kept", () => {
	for (const version of ["3.5.4", "3.8.0", "4.0.0", "garbage"]) {
		const r = bedChamberHeatersOf(machine(version, { ...HEAT_37_DSF }));
		assert.equal(r.known, false, version);
		assert.ok(!r.known);
		assert.equal(r.boardReported, true);
		assert.equal(r.reported, version);
		assert.ok(!("beds" in r), "an unknown line carries no heater list to misread");
	}
});

test("no board yet: unknown, and marked as not reported", () => {
	const r = bedChamberHeatersOf(machine(null, { ...HEAT_36 }));
	assert.ok(!r.known);
	assert.equal(r.boardReported, false);
});

test("values that are not heater numbers are dropped, not thrown on", () => {
	// The live-patch route reaches the store without the shape gate, so the
	// reader cannot assume what conformModelKey would have guaranteed.
	const a = bedChamberHeatersOf(machine("3.7.1", { bedHeaterMapping: [[0, "1", -1, 2.5, null], "x", null, [3]], chamberHeaterMapping: 7 }));
	assert.ok(a.known);
	assert.deepEqual(a.beds, [{ slot: 0, heater: 0 }, { slot: 3, heater: 3 }]);
	assert.deepEqual(a.chambers, []);
	const b = bedChamberHeatersOf(machine("3.6.3", { bedHeaters: ["0", 1, null, 2.5], chamberHeaters: undefined }));
	assert.ok(b.known);
	assert.deepEqual(b.beds, [{ slot: 1, heater: 1 }]);
	assert.deepEqual(b.chambers, []);
});

// --- the shape gate carries the 3.7 fields ------------------------------------

test("conformModelKey keeps a served mapping and fills an absent or mis-typed one", () => {
	const served = conformModelKey("heat", { heaters: [], bedHeaterMapping: [[0, 1]], chamberHeaterMapping: "x" });
	assert.ok(served.ok);
	const v = served.value as Record<string, unknown>;
	assert.deepEqual(v.bedHeaterMapping, [[0, 1]]);
	assert.deepEqual(v.chamberHeaterMapping, []);
	// The boot model carries none of the four: before a board reports there is
	// no line, and nothing to read them for.
	assert.deepEqual(Object.keys(emptyModel().heat), ["heaters"]);
});

// --- Tools & heaters card: the bed rows ---------------------------------------

test("Tools & heaters, 3.6: one bed row, heater 0, addressed as bed 0", () => {
	const rows = bedControlRows(bedChamberHeatersOf(machine("3.6.3", HEAT_36)));
	assert.deepEqual(rows, [{ slot: 0, heater: 0 }]);
});

test("Tools & heaters, 3.7: one bed row, heater 0, addressed as bed 0 (rr and DSF shapes)", () => {
	for (const heat of [HEAT_37_RR, HEAT_37_DSF]) {
		assert.deepEqual(bedControlRows(bedChamberHeatersOf(machine("3.7.1", heat))), [{ slot: 0, heater: 0 }]);
	}
});

test("Tools & heaters, 3.7: a bed on several heaters has a row for each, all on the same slot", () => {
	const rows = bedControlRows(bedChamberHeatersOf(machine("3.7.1", { bedHeaterMapping: [[0, 5], [6]], chamberHeaterMapping: [] })));
	assert.deepEqual(rows, [{ slot: 0, heater: 0 }, { slot: 0, heater: 5 }, { slot: 1, heater: 6 }]);
});

test("Tools & heaters, 3.6: the row is the first bed heater and its command says bed 0, as before GIT_240", () => {
	// Regression pin of main's card: `bedHeaters.find(i => i >= 0)` for the row
	// and a fixed `M140 P0` for the command. Kept exactly; see bedControlRows.
	const rows = bedControlRows(bedChamberHeatersOf(machine("3.6.3", { bedHeaters: [-1, 4, 5], chamberHeaters: [] })));
	assert.deepEqual(rows, [{ slot: 0, heater: 4 }]);
});

test("Tools & heaters: unknown firmware has no bed row", () => {
	assert.deepEqual(bedControlRows(bedChamberHeatersOf(machine("3.8.0", HEAT_37_DSF))), []);
	assert.deepEqual(bedControlRows(bedChamberHeatersOf(machine(null, HEAT_36))), []);
});

test("bed rows are named so two slots cannot both read Bed", () => {
	assert.equal(bedName(0), "Bed");
	assert.equal(bedName(1), "Bed 1");
});

// --- what the UI says when it cannot tell --------------------------------------

test("the notice is silent on a known line and before any board reports", () => {
	assert.equal(bedChamberNotice(bedChamberHeatersOf(machine("3.6.3", HEAT_36))), null);
	assert.equal(bedChamberNotice(bedChamberHeatersOf(machine("3.7.1", HEAT_37_RR))), null);
	assert.equal(bedChamberNotice(bedChamberHeatersOf(machine(null, HEAT_36))), null);
});

test("the notice names the firmware it could not place", () => {
	const text = bedChamberNotice(bedChamberHeatersOf(machine("3.8.0", HEAT_37_DSF)));
	assert.ok(text !== null);
	assert.match(text, /3\.8\.0/);
	assert.match(text, /3\.6/);
	assert.match(text, /3\.7/);
	const none = bedChamberNotice(bedChamberHeatersOf({ boards: [{}], heat: { heaters: [], ...HEAT_36 } } as never));
	assert.ok(none !== null);
	assert.match(none, /no firmware version/);
});

// --- Temperatures card and Settings heater colours: the series ------------------

const toolchanger = (firmwareVersion: string, heat: Record<string, unknown>) => {
	const om = machine(firmwareVersion, heat);
	return {
		heaters: [heater(), heater(), heater(), heater(), heater()],
		bedChamber: bedChamberHeatersOf(om),
		tools: [tool(0, "T0", [1]), tool(1, "T1", [2]), tool(2, "T2", [3]), tool(3, "T3", [4])],
	};
};

test("Temperatures / Settings, both lines: heater 0 is the Bed in the bed's colour", () => {
	for (const [version, heat] of [["3.6.3", HEAT_36], ["3.7.1", HEAT_37_RR], ["3.7.1", HEAT_37_DSF]] as const) {
		const series = heaterSeries(toolchanger(version, heat), {}, "dark");
		assert.deepEqual(series.map(s => s.label), ["Bed", "T0", "T1", "T2", "T3"], version);
		assert.equal(series[0]!.stroke, BED_COLOR, version);
		assert.deepEqual(series.slice(1).map(s => s.stroke), TOOL_COLORS.slice(0, 4), version);
	}
});

test("Temperatures / Settings, 3.7: every heater of a multi-heater bed is a Bed line; a chamber is a Chamber", () => {
	const series = heaterSeries(toolchanger("3.7.1", { bedHeaterMapping: [[0, 1]], chamberHeaterMapping: [[4]] }), {}, "dark");
	assert.deepEqual(series.map(s => s.label), ["Bed", "Bed", "T1", "T2", "Chamber"]);
	assert.deepEqual(series.map(s => s.stroke), [BED_COLOR, BED_COLOR, TOOL_COLORS[0], TOOL_COLORS[1], CHAMBER_COLOR]);
});

test("Temperatures / Settings, unknown firmware: no line is called Bed or Chamber", () => {
	const series = heaterSeries(toolchanger("3.8.0", HEAT_37_DSF), {}, "dark");
	assert.deepEqual(series.map(s => s.label), ["Heater 0", "T0", "T1", "T2", "T3"]);
	assert.ok(!series.some(s => s.stroke === BED_COLOR || s.stroke === CHAMBER_COLOR));
});

// --- compile-time: the raw fields cannot be named, the result cannot be forged ---

test("typed code can neither read the four fields off heat nor build the result by hand", () => {
	// Checked by `tsc -b`, not at run time: if `Heat` regained one of the fields,
	// or the result type lost its brand, tsc would report an unused expect-error
	// directive here.
	const heat = emptyModel().heat;
	// @ts-expect-error heat.bedHeaters is not declared: bedChamberHeatersOf is the reader
	void heat.bedHeaters;
	// @ts-expect-error nor is the 3.7 mapping
	void heat.bedHeaterMapping;
	// @ts-expect-error nor chamberHeaters
	void heat.chamberHeaters;
	// @ts-expect-error nor the chamber mapping
	void heat.chamberHeaterMapping;
	// @ts-expect-error a hand-written list is not a BedChamberHeaters
	const forged: BedChamberHeaters = { known: true, line: "3.7", beds: [{ slot: 0, heater: 0 }], chambers: [] };
	void forged;
	heaterSeries({
		heaters: [],
		tools: [],
		// @ts-expect-error heaterSeries takes the resolved value, not raw arrays
		bedChamber: { beds: [0], chambers: [] },
	}, {}, "dark");
	assert.ok(true);
});

// --- the fence: nothing else reads the raw fields -------------------------------

const SRC = new URL("../src", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const RAW_FIELD = /\b(?:bedHeaters|chamberHeaters|bedHeaterMapping|chamberHeaterMapping)\b/;

/**
 * Where the four field names may appear, relative to src/. Each entry is a
 * WRITER or the declaration, never a second reader:
 *  - om/bedChamberHeaters.ts — the reader;
 *  - om/types.ts — the Heat type, the boot model and the shape gate;
 *  - dev/cardScenarios.ts — Card Lab's fixture, which builds a board model.
 */
const RAW_FIELD_ALLOWED: readonly string[] = ["om/bedChamberHeaters.ts", "om/types.ts", "dev/cardScenarios.ts"];

/** Code only: a comment may name the fields it is explaining. */
const stripComments = (source: string): string =>
	source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

function rawFieldViolation(path: string, source: string): boolean {
	return !RAW_FIELD_ALLOWED.includes(path) && RAW_FIELD.test(stripComments(source));
}

function* sourceFiles(dir: string): Generator<string> {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) yield* sourceFiles(full);
		else if (/\.tsx?$/.test(entry.name)) yield full;
	}
}

test("the fence bites: a card reading a raw field is a violation, the reader is not", () => {
	const offending = "const bed = app.om.om.heat.bedHeaters.find(i => i >= 0);";
	assert.equal(rawFieldViolation("cards/ToolsHeatersCard.tsx", offending), true);
	assert.equal(rawFieldViolation("cards/X.tsx", "x.heat.chamberHeaterMapping"), true);
	assert.equal(rawFieldViolation("om/bedChamberHeaters.ts", offending), false);
	assert.equal(rawFieldViolation("cards/X.tsx", "// reads heat.bedHeaters through the accessor\nconst a = 1;"), false);
});

test("no source file outside the reader touches heat's bed or chamber fields", () => {
	const violations: string[] = [];
	let scanned = 0;
	for (const file of sourceFiles(SRC)) {
		scanned++;
		const rel = relative(SRC, file).split(sep).join("/");
		if (rawFieldViolation(rel, readFileSync(file, "utf8"))) violations.push(rel);
	}
	assert.ok(scanned > 100, `the walk found the source tree (${scanned} files)`);
	assert.deepEqual(violations, []);
});
