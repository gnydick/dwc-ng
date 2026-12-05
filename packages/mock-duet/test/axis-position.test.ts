/**
 * Tool offsets, and the one place an axis position is written (#226;
 * invariant `mock-duet/user-position-is-machine-plus-tool-offset`, declared in
 * src/axisPosition.ts).
 *
 * RRF subtracts the selected tool's offset from the requested position
 * (reference/duet-gcode.md, G10), so machine = user − offset. A mock that
 * wrote both fields equal could not tell a UI that renders the user position
 * from one that renders the machine position — which is exactly the defect
 * #226 is.
 *
 * Every expected number below is arithmetic on the capture's own offsets, the
 * axis's own declared min, or the G-code the test sent — none is read back
 * from the code under test.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Machine } from "../src/machine.ts";
import { scenarios } from "../src/scenarios/index.ts";
import { loadCaptureFile } from "../src/capture.ts";
import { startMock, fetchStitched } from "./helpers.ts";

// Gabe's toolchanger: T0's offsets are X 40.273, Y -2.935, Z -1.05.
const TOOLCHANGER = new URL("../captures/om-snapshot-2026-07-12.json", import.meta.url);
const toolchanger = (): Machine => new Machine(undefined, loadCaptureFile(TOOLCHANGER));
const axis = (machine: Machine, letter: string): any =>
	machine.om.move.axes.find((a: any) => a.letter === letter);

/** Float noise only — 100 − 40.273 is not exactly 59.727 in binary. */
const near = (actual: number, expected: number, what: string): void =>
	assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: got ${actual}, expected ${expected}`);

test("the capture's T0 really has the offsets this suite's arithmetic uses", () => {
	// Positive control for everything below: were these zero, every "user ≠
	// machine" assertion would be comparing a number with itself.
	assert.deepEqual(toolchanger().om.tools[0].offsets.slice(0, 3), [40.273, -2.935, -1.05]);
});

test("T0 then G1 X100: the user position is 100 and the machine position is 100 − offset", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100 Y50 Z10");

	near(axis(machine, "X").userPosition, 100, "X user");
	near(axis(machine, "X").machinePosition, 100 - 40.273, "X machine");
	near(axis(machine, "Y").userPosition, 50, "Y user");
	near(axis(machine, "Y").machinePosition, 50 + 2.935, "Y machine");
	near(axis(machine, "Z").userPosition, 10, "Z user");
	near(axis(machine, "Z").machinePosition, 10 + 1.05, "Z machine");
});

test("with no tool selected the two positions are the same number", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("G90\nG1 X100");
	assert.equal(machine.om.state.currentTool, -1);
	near(axis(machine, "X").userPosition, 100, "X user");
	near(axis(machine, "X").machinePosition, 100, "X machine");
});

test("G91 adds to the USER position", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100");
	machine.execute("G91\nG1 X10");
	near(axis(machine, "X").userPosition, 110, "X user");
	near(axis(machine, "X").machinePosition, 110 - 40.273, "X machine");
});

test("a tool change keeps the head where it physically is and re-derives the user position", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	const x = axis(machine, "X"), z = axis(machine, "Z");

	// X is parked at the dock (its own max) in MACHINE coordinates; Z did not
	// move at all, so it still sits on the min it homed to.
	near(x.machinePosition, x.max, "X machine, parked");
	near(x.userPosition, x.max + 40.273, "X user, parked");
	near(z.machinePosition, z.min, "Z machine, unmoved");
	near(z.userPosition, z.min - 1.05, "Z user, unmoved");

	// T1's offsets are a different three numbers (40.491, -2.324, -1.13).
	machine.execute("T1");
	near(x.machinePosition, x.max, "X machine under T1");
	near(x.userPosition, x.max + 40.491, "X user under T1");
	near(z.userPosition, z.min - 1.13, "Z user under T1");

	machine.execute("T-1");
	near(x.userPosition, x.machinePosition, "X with no tool");
	near(z.userPosition, z.machinePosition, "Z with no tool");
	near(z.machinePosition, z.min, "Z machine never moved");
});

test("G28 homes to MACHINE min; the user position carries the selected tool's offset", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100 Z10");
	machine.execute("G28");
	for (const [letter, offset] of [["X", 40.273], ["Y", -2.935], ["Z", -1.05], ["U", 0]] as const) {
		const a = axis(machine, letter);
		near(a.machinePosition, a.min, `${letter} machine`);
		near(a.userPosition, a.min + offset, `${letter} user`);
	}
});

test("G10 P0 X5 sets the offset, moves the user position of the selected tool, and bumps seqs.tools", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100 Y50");
	const toolsSeq = machine.seqs["tools"]!;

	assert.equal(machine.execute("G10 P0 X5"), "");

	assert.equal(machine.om.tools[0].offsets[0], 5);
	assert.equal(machine.om.tools[0].offsets[1], -2.935, "a letter that was not given keeps its offset");
	// The head did not move: only what the firmware CALLS that place changed.
	near(axis(machine, "X").machinePosition, 100 - 40.273, "X machine");
	near(axis(machine, "X").userPosition, 100 - 40.273 + 5, "X user");
	near(axis(machine, "Y").userPosition, 50, "Y user");
	assert.ok(machine.seqs["tools"]! > toolsSeq, "the UI only refetches tools when seqs.tools moves");
});

test("G10 L1 is the same form, and offsets are indexed by move.axes index, not by XYZ", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T2");
	machine.execute("G10 L1 P2 U1.5 C-3");
	// X Y Z U V W C -> U is index 3, C is index 6.
	assert.equal(machine.om.tools[2].offsets[3], 1.5);
	assert.equal(machine.om.tools[2].offsets[6], -3);
	near(axis(machine, "U").userPosition, axis(machine, "U").machinePosition + 1.5, "U user");
	near(axis(machine, "C").userPosition, axis(machine, "C").machinePosition - 3, "C user");
});

test("G10 on a tool that is not selected changes its offsets and nobody's position", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100");
	machine.execute("G10 P1 X7");
	assert.equal(machine.om.tools[1].offsets[0], 7);
	near(axis(machine, "X").userPosition, 100, "X user");
	near(axis(machine, "X").machinePosition, 100 - 40.273, "X machine");
});

test("the G10 forms that are not a tool offset leave every offset alone", () => {
	const machine = toolchanger();
	const before = structuredClone(machine.om.tools.map((t: any) => t.offsets));
	const toolsSeq = machine.seqs["tools"];
	machine.execute("G10");                // retract
	machine.execute("G10 L2 P1 X10 Y10");  // workplace origin
	machine.execute("G10 L20 P1 X0 Y0");   // workplace origin, relative
	assert.deepEqual(machine.om.tools.map((t: any) => t.offsets), before);
	assert.equal(machine.seqs["tools"], toolsSeq);
});

test("G10 P R S is the tool-temperature form: it sets the setpoints and no offset", () => {
	const machine = toolchanger();
	const before = structuredClone(machine.om.tools[1].offsets);
	machine.execute("G10 P1 R140 S205");
	assert.equal(machine.om.tools[1].active[0], 205);
	assert.equal(machine.om.tools[1].standby[0], 140);
	assert.deepEqual(machine.om.tools[1].offsets, before);
});

test("M114 reports user positions and machine step counts", () => {
	const machine = toolchanger();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100");
	const reply = machine.execute("M114");
	assert.match(reply, /^X:100\.000 /);
	const stepsPerMm = axis(machine, "X").stepsPerMm;
	const firstCount = Number(/Count (-?\d+)/.exec(reply)![1]);
	assert.equal(firstCount, Math.round((100 - 40.273) * stepsPerMm));
});

test("a print's simulated nozzle path is in user coordinates of the tool it selected", () => {
	const machine = new Machine(scenarios["mid-print"]);
	machine.om.tools[0].offsets[0] = 12.5; // direct: the offset is plain data
	machine.advance(1_000);
	assert.equal(machine.om.state.currentTool, 0);
	const x = machine.om.move.axes[0];
	near(x.userPosition - x.machinePosition, 12.5, "X user − machine");
});

test("a reset machine still derives the user position", () => {
	const machine = toolchanger();
	machine.reset();
	machine.execute("G28");
	machine.execute("T0");
	machine.execute("G90\nG1 X100");
	near(axis(machine, "X").machinePosition, 100 - 40.273, "X machine after reset");
});

test("the user position cannot be written at all — it is not a second stored fact", () => {
	const machine = toolchanger();
	assert.throws(() => { axis(machine, "X").userPosition = 5; }, TypeError);
});

test("both dialects serve the derived user position", async () => {
	const mock = await startMock({ model: loadCaptureFile(TOOLCHANGER) });
	try {
		const key = await mock.connect();
		mock.machine.execute("G28");
		mock.machine.execute("T0");
		mock.machine.execute("G90\nG1 X100");

		const live = (await mock.getJson("rr_model?flags=d99fn", key)).result;
		near(live.move.axes[0].userPosition, 100, "live projection user");
		near(live.move.axes[0].machinePosition, 100 - 40.273, "live projection machine");

		const full = await fetchStitched(mock, key, "move.axes", "d99vno");
		near(full[0].userPosition, 100, "full fetch user");
		near(full[0].machinePosition, 100 - 40.273, "full fetch machine");
	} finally {
		await mock.close();
	}
});

// ---- the fence: no other file writes a position ----

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const OWNER = "axisPosition.ts";

/**
 * A write to either position field: `.userPosition =`, `.machinePosition +=`,
 * `["userPosition"] =`, `++`/`--` on either side. `==`/`===` are comparisons.
 */
const FIELD = String.raw`(?:\.\s*(?:userPosition|machinePosition)|\[\s*["'\x60](?:userPosition|machinePosition)["'\x60]\s*\])`;
const POSITION_WRITE = new RegExp(
	String.raw`${FIELD}\s*(?:=(?!=)|[-+*/%]=|\+\+|--)|(?:\+\+|--)\s*[\w.$\[\]]*${FIELD}`,
);

/** The rule, as a pure predicate over one file's text. */
function positionWrites(source: string): string[] {
	const out: string[] = [];
	source.split(/\r?\n/).forEach((line, i) => {
		const trimmed = line.trimStart();
		if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return; // commentary, not code
		if (POSITION_WRITE.test(line)) out.push(`line ${i + 1}: ${line.trim()}`);
	});
	return out;
}

function sourceFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
		entry.isDirectory() ? sourceFiles(join(dir, entry.name))
			: entry.name.endsWith(".ts") ? [join(dir, entry.name)] : []);
}

test("no file in mock-duet/src writes an axis position except the module that owns them", () => {
	const files = sourceFiles(SRC);
	assert.ok(files.length > 15, `expected to scan the whole of src; found ${files.length} files`);
	const offenders = files
		.filter(file => !file.endsWith(OWNER))
		.flatMap(file => positionWrites(readFileSync(file, "utf8")).map(hit => `${file}: ${hit}`));
	assert.deepEqual(offenders, [], `axis positions are written only through src/${OWNER}`);
});

test("the fence would see the owner's own write, so its silence elsewhere means something", () => {
	const owner = readFileSync(join(SRC, OWNER), "utf8");
	assert.ok(positionWrites(owner).length >= 1, "the owning module's write must match the pattern");
});

// ---- red checks: prove the rule bites on text that is not on disk ----

test("red check: the paired assignment this ticket removed is rejected", () => {
	assert.equal(positionWrites("\taxis.userPosition = axis.machinePosition = axis.min;").length, 1);
});

test("red check: a lone machinePosition write, compound and bracket forms are rejected", () => {
	assert.equal(positionWrites("x.machinePosition = 5;").length, 1);
	assert.equal(positionWrites("x.userPosition += 5;").length, 1);
	assert.equal(positionWrites('x["machinePosition"] = 5;').length, 1);
	assert.equal(positionWrites("x.machinePosition++;").length, 1);
	assert.equal(positionWrites("--x.userPosition;").length, 1);
});

test("red check: reads, comparisons, object-literal keys and commentary are clean", () => {
	assert.deepEqual(positionWrites("const p = axis.userPosition;"), []);
	assert.deepEqual(positionWrites("if (a.machinePosition === b.machinePosition) return;"), []);
	assert.deepEqual(positionWrites("\t\tmachinePosition: a.machinePosition,"), []);
	assert.deepEqual(positionWrites("\t// axis.userPosition = axis.machinePosition = v"), []);
});
