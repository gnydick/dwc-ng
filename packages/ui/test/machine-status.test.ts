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
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MACHINE_STATUSES, MachineStatus, jobViewOf, preflightTone, type JobView, type StatusTone } from "../src/om/machineStatus.ts";
import { isJobActive } from "../src/om/job.ts";
import { firmwareLineOf } from "../src/om/firmware.ts";
import { scenarioModel } from "../src/dev/cardScenarios.ts";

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

test("the mapping is the same whichever pinned line the board reports", () => {
	for (const [version, line] of [["3.6.3", "3.6"], ["3.7.1", "3.7"]] as const) {
		const om = scenarioModel("printing");
		om.boards[0]!.firmwareVersion = version;
		assert.equal(firmwareLineOf(om), line, "the fixture is on the line it says");
		for (const name of Object.keys(EXPECTED)) {
			om.state.status = name;
			const status = MachineStatus.read(om.state.status);
			assert.deepEqual(jobViewOf(status), EXPECTED[name]!.job, `${name} at ${version}`);
			assert.equal(preflightTone(status), EXPECTED[name]!.preflight, `${name} at ${version}`);
		}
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

test("no component compares state.status to a literal itself", () => {
	// Positive control: the pattern matches the form main had in Shell.tsx.
	const pattern = /state\.status\s*[!=]==/;
	assert.ok(pattern.test(`"chip-ok": app.om.om.state.status === "idle",`));
	for (const rel of ["../src/shell/Shell.tsx", "../src/cards/ActiveJobCard.tsx", "../src/cards/FileCards.tsx", "../src/om/job.ts"]) {
		assert.equal(pattern.test(read(rel)), false, `${rel} must ask om/machineStatus.ts`);
	}
});
