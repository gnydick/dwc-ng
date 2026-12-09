/**
 * The machine status, read once and switched on exhaustively (GIT_244).
 *
 * Where each expectation comes from:
 *  - the status vocabulary is the two vendored enums, read here from
 *    reference/ (3.6.3) and reference/3.7/ (3.7.1) — not from the module under
 *    test;
 *  - the 3.6.3 rows of the tables are what main rendered before `held`
 *    existed: the job card was active for processing, paused, pausing,
 *    resuming, cancelling and simulating, its chip was "warn" for paused and
 *    "busy" otherwise, its toggle was Resume for paused and Pause otherwise;
 *    the preflight chip was ok for idle, busy for processing and busy, warn
 *    for paused, fault for halted and unstyled for the rest;
 *  - `held` follows the Duet documentation for M25.1 and M24
 *    (reference/3.7/duet-gcode.md): M24 releases a feed hold, M25 is rejected
 *    during one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MACHINE_STATUSES, MachineStatus, isIdle, jobViewOf, preflightTone, type JobView, type StatusTone } from "../src/om/machineStatus.ts";
import { isJobActive } from "../src/om/job.ts";

const read = (rel: string): string => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

/** The values of a vendored `enum MachineStatus`. */
function vendoredStatuses(rel: string): string[] {
	return [...read(rel).matchAll(/^\s+\w+\s*=\s*"(\w+)"/gm)].map(m => m[1]!);
}
const STATUSES_363 = vendoredStatuses("../../../reference/objectmodel/src/state/MachineStatus.ts");
const STATUSES_371 = vendoredStatuses("../../../reference/3.7/objectmodel/src/state/MachineStatus.ts");

const ACTIVE = (tone: "busy" | "warn", toggle: "pause" | "resume"): JobView => ({ kind: "active", tone, toggle });
const NONE: JobView = { kind: "none" };

/** What main showed for every 3.6.3 status, plus the one 3.7.1 adds. */
const EXPECTED: Record<string, { job: JobView; preflight: StatusTone }> = {
	disconnected: { job: NONE, preflight: "plain" },
	starting: { job: NONE, preflight: "plain" },
	updating: { job: NONE, preflight: "plain" },
	off: { job: NONE, preflight: "plain" },
	halted: { job: NONE, preflight: "fault" },
	pausing: { job: ACTIVE("busy", "pause"), preflight: "plain" },
	paused: { job: ACTIVE("warn", "resume"), preflight: "warn" },
	resuming: { job: ACTIVE("busy", "pause"), preflight: "plain" },
	cancelling: { job: ACTIVE("busy", "pause"), preflight: "plain" },
	processing: { job: ACTIVE("busy", "pause"), preflight: "busy" },
	simulating: { job: ACTIVE("busy", "pause"), preflight: "plain" },
	busy: { job: NONE, preflight: "busy" },
	changingTool: { job: NONE, preflight: "plain" },
	idle: { job: NONE, preflight: "ok" },
	// 3.7.1 only: shown as paused is, and Resume (M24) is the control.
	held: { job: ACTIVE("warn", "resume"), preflight: "warn" },
};

test("the vendored enums were read (the scan is alive)", () => {
	assert.equal(STATUSES_363.length, 14);
	assert.equal(STATUSES_371.length, 15);
	assert.ok(STATUSES_363.includes("paused") && STATUSES_371.includes("paused"));
});

test("the known statuses are exactly the union of the 3.6.3 and 3.7.1 enums", () => {
	const union = [...new Set([...STATUSES_363, ...STATUSES_371])].sort();
	assert.deepEqual([...MACHINE_STATUSES].sort(), union);
	assert.deepEqual(Object.keys(EXPECTED).sort(), union, "this test's own table covers every status");
});

test("held is the only status 3.7.1 adds, and 3.7.1 removes none", () => {
	assert.deepEqual(STATUSES_371.filter(s => !STATUSES_363.includes(s)), ["held"]);
	assert.deepEqual(STATUSES_363.filter(s => !STATUSES_371.includes(s)), []);
});

test("every 3.6.3 status maps as main mapped it; held maps as paused does", () => {
	for (const [name, want] of Object.entries(EXPECTED)) {
		const status = MachineStatus.read(name);
		assert.equal(status.known, name, name);
		assert.equal(status.text, name, name);
		assert.deepEqual(jobViewOf(status), want.job, `job view of ${name}`);
		assert.equal(preflightTone(status), want.preflight, `preflight tone of ${name}`);
	}
});

test("held: the job is active and the one toggle is Resume, never Pause", () => {
	const view = jobViewOf(MachineStatus.read("held"));
	assert.deepEqual(view, { kind: "active", tone: "warn", toggle: "resume" });
	assert.equal(isJobActive("held"), true);
});

/** True only when the two tuple types are the same. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

test("the mapping has no way to be given a firmware line", () => {
	// The mapping must be the same at 3.6.3 and at 3.7.1. Running it at both
	// proves nothing, because it never sees the line. What can be checked is
	// that it CANNOT see one: each function takes the status and nothing else
	// (checked by tsc -b, which compiles this file), and the module imports
	// nothing, so om/firmware.ts is out of its reach.
	const takesOnlyTheStatus: [
		Same<Parameters<typeof MachineStatus.read>, [raw: unknown]>,
		Same<Parameters<typeof jobViewOf>, [status: MachineStatus]>,
		Same<Parameters<typeof preflightTone>, [status: MachineStatus]>,
		Same<Parameters<typeof isIdle>, [status: MachineStatus]>,
	] = [true, true, true, true];
	// Positive control: a second parameter is a different type.
	const control: Same<[status: MachineStatus, line: string], [status: MachineStatus]> = false;
	assert.deepEqual([...takesOnlyTheStatus, control], [true, true, true, true, false]);

	const anImport = /^\s*import\b|\bimport\s*\(|\brequire\s*\(/m;
	// Positive control: the pattern matches the import that would bring the line in.
	assert.match('import { firmwareLineOf } from "./firmware.ts";', anImport);
	assert.match('const f = await import("./firmware.ts");', anImport);
	assert.doesNotMatch(read("../src/om/machineStatus.ts"), anImport);
});

test("only idle reads as idle; held and an unknown status do not", () => {
	// The expectation is a literal: idle is the one status at which the
	// machine is doing nothing and is ready to be moved.
	for (const name of [...new Set([...STATUSES_363, ...STATUSES_371])]) {
		assert.equal(isIdle(MachineStatus.read(name)), name === "idle", name);
	}
	assert.equal(isIdle(MachineStatus.read("held")), false);
	for (const raw of ["warpDrive", "Idle", "idle ", "", undefined, null]) {
		assert.equal(isIdle(MachineStatus.read(raw)), false, String(raw));
	}
});

test("an unknown status keeps its raw name and is treated as no known state", () => {
	for (const raw of ["warpDrive", "Held", "PAUSED", "idle ", "toString", "constructor", "__proto__"]) {
		const status = MachineStatus.read(raw);
		assert.equal(status.known, null, raw);
		assert.equal(status.text, raw, "shown by the name the board gave");
		assert.deepEqual(jobViewOf(status), { kind: "unknown", text: raw });
		assert.equal(preflightTone(status), "plain", "no known state's colour");
		assert.equal(isJobActive(raw), false);
	}
});

test("a status that is no text at all is unknown and still not blank", () => {
	for (const raw of [undefined, null, 7, "", {}]) {
		const status = MachineStatus.read(raw);
		assert.equal(status.known, null);
		assert.notEqual(status.text.trim(), "");
		assert.equal(jobViewOf(status).kind, "unknown");
	}
});

// --- the fence: nothing outside om/machineStatus.ts compares a status to a status literal ---

/** Every .ts and .tsx file under src/, as paths from src/ with forward slashes. */
function sourceFiles(): string[] {
	const root = fileURLToPath(new URL("../src/", import.meta.url));
	return readdirSync(root, { recursive: true, encoding: "utf8" })
		.map(p => p.replaceAll("\\", "/"))
		.filter(p => /\.tsx?$/.test(p))
		.sort();
}

/**
 * Comparisons of a status value to a machine-status literal, either way
 * round: the last name of the value ends in "status" (state.status, a local
 * named status, machineStatus()), and the literal is one of the vendored
 * statuses. A chip colour (statusTone() === "busy") is not a status: its name
 * does not end in one.
 *
 * The connection's own status (om.connection.status, a different field with
 * its own vocabulary, which also has a "disconnected") is not a machine
 * status and is left out by name.
 *
 * What this cannot see: a status copied into a name that does not end in "status",
 * a list of literals searched with includes, and a switch on the raw text.
 */
function statusComparisons(source: string, statuses: readonly string[]): string[] {
	const literal = "[\"'" + "\x60" + "](?:" + statuses.join("|") + ")[\"'" + "\x60" + "]";
	const operand = "[\\w$.?!()\\[\\]]+";
	const either = new RegExp("(" + operand + ")\\s*[!=]==?\\s*" + literal + "|" + literal + "\\s*[!=]==?\\s*(" + operand + ")", "g");
	const found: string[] = [];
	for (const m of source.matchAll(either)) {
		const value = (m[1] ?? m[2])!;
		const lastName = value.replace(/[()!?\[\]]+$/, "").split(/\??\./).pop()!;
		if (!/status$/i.test(lastName)) continue;
		if (/(^|\.)connection\??\.status$/.test(value)) continue;
		found.push(m[0]);
	}
	return found;
}

test("the fence's pattern sees the forms it must and leaves the others alone", () => {
	const statuses = [...new Set([...STATUSES_363, ...STATUSES_371])];
	const caught = [
		'"chip-ok": app.om.om.state.status === "idle",', // main, Shell.tsx
		'if (status !== "idle") return;', // an alias, as shaping/preconditions.ts had
		"if (om.state?.status == 'held') {}",
		'const p = "paused" === props.status;',
		'when={machineStatus() !== "processing"}',
		'if (s.state.status!=="busy") {}',
	];
	for (const line of caught) assert.equal(statusComparisons(line, statuses).length, 1, line);
	const left = [
		'<Show when={app.om.connection.status === "disconnected"}>', // the connection, not the machine
		'om.connection?.status !== "disconnected"',
		'"is-pending": state() === "idle",', // a button's own send state
		'"chip-busy": statusTone() === "busy",', // a chip colour from preflightTone
		'if (f.status === "ok") {}', // not a machine status
		'status() === "saving"',
		'case "idle":',
	];
	for (const line of left) assert.deepEqual(statusComparisons(line, statuses), [], line);
});

test("nothing under src/ but om/machineStatus.ts compares a status to a status literal", () => {
	const statuses = [...new Set([...STATUSES_363, ...STATUSES_371])];
	const files = sourceFiles();
	// The walk is alive: it reached the four files main compared in, and the
	// one file that is allowed to.
	for (const must of ["shell/Shell.tsx", "cards/ActiveJobCard.tsx", "cards/FileCards.tsx", "om/job.ts", "shaping/preconditions.ts", "om/machineStatus.ts"]) {
		assert.ok(files.includes(must), must + " was scanned");
	}
	const offenders: string[] = [];
	for (const rel of files) {
		if (rel === "om/machineStatus.ts") continue;
		for (const hit of statusComparisons(read("../src/" + rel), statuses)) offenders.push(rel + ": " + hit);
	}
	assert.deepEqual(offenders, [], "ask om/machineStatus.ts");
});
