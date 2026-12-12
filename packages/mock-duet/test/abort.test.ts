/**
 * The two codes the Shaping screen's ABORT sends (GIT_254), at both pinned
 * firmware lines: `M25.1 S1` on 3.7.1 and the `abort` meta-command on 3.6.3.
 *
 * Every test runs at BOTH versions, so each line is the other's control: a
 * handler that ignored the firmware line fails one of them.
 *
 * Where the expectations come from (none of them from the mock itself):
 *  - `M25.1 S1`: reference/3.7/duet-gcode.md, M25.1 — "Stop and abort: once
 *    motion has stopped, discard the queued moves, abort the current job and
 *    abort all running macros", and "A job in progress is aborted, which turns
 *    all heaters off without running stop.g or cancel.g ... The motors stay
 *    energised and the axes stay homed";
 *  - 3.6.3 has no M25.1 at all, with or without S1: the same "Command is not
 *    supported" warning test/feed-hold.test.ts pins for the bare code;
 *  - `abort`: a recognised keyword at both lines (reference/duet-gcode.md and
 *    reference/3.7/duet-gcode.md, "Conditional execution, loops, and other
 *    command words"), and docs.duet3d.com Gcode_meta_commands: "This causes
 *    all nested macros and the current print file (if any) to be terminated."
 *
 * What is NOT measured on a board is listed in docs/mock-parity.md.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/machine.ts";
import { scenarios } from "../src/scenarios/index.ts";
import { FIRMWARE_VERSIONS, type FirmwareVersion } from "../src/firmware.ts";
import { startMock } from "./helpers.ts";

function machineIn(scenario: "mid-print" | "idle", firmware: FirmwareVersion): Machine {
	return new Machine(scenarios[scenario], undefined, undefined, undefined, undefined, firmware);
}

function expectAt<T>(firmware: FirmwareVersion, by: Record<FirmwareVersion, T>): T {
	return by[firmware];
}

const homedLetters = (machine: Machine): string =>
	(machine.om.move.axes as Array<{ letter: string; homed: boolean }>).filter(a => a.homed).map(a => a.letter).join("");

for (const firmware of FIRMWARE_VERSIONS) {
	test(`${firmware}: M25.1 S1 during a print`, () => {
		const machine = machineIn("mid-print", firmware);
		assert.equal(machine.om.state.status, "processing", "the fixture is a running print");
		const homed = homedLetters(machine);
		const reply = machine.execute("M25.1 S1");
		assert.equal(reply, expectAt(firmware, { "3.6.3": "Warning: M25.1: Command is not supported", "3.7.1": "" }));
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "processing", "3.7.1": "idle" }));
		assert.equal(machine.om.job.file === null, expectAt(firmware, { "3.6.3": false, "3.7.1": true }), "the job is aborted on 3.7.1 only");
		assert.equal(homedLetters(machine), homed, "the axes stay homed either way");
	});

	test(`${firmware}: M25.1 S1 turns the heaters off with the job it aborts`, () => {
		const machine = machineIn("mid-print", firmware);
		const hot = (): boolean => (machine.om.heat.heaters as Array<{ state: string } | null>).some(h => h !== null && h.state === "active");
		assert.equal(hot(), true, "the fixture is printing with heaters on");
		machine.execute("M25.1 S1");
		assert.equal(hot(), expectAt(firmware, { "3.6.3": true, "3.7.1": false }));
	});

	test(`${firmware}: M25.1 S1 with nothing running changes nothing and is not left held`, () => {
		const machine = machineIn("idle", firmware);
		const reply = machine.execute("M25.1 S1");
		assert.equal(reply, expectAt(firmware, { "3.6.3": "Warning: M25.1: Command is not supported", "3.7.1": "" }));
		assert.equal(machine.om.state.status, "idle");
		assert.equal(machine.feedHeld, false, "S1 keeps nothing, so there is no hold for M24 to release");
	});

	test(`${firmware}: M25.1 S1 during a feed hold ends the hold and the job`, () => {
		const machine = machineIn("mid-print", firmware);
		machine.execute("M25.1");
		assert.equal(machine.feedHeld, expectAt(firmware, { "3.6.3": false, "3.7.1": true }), "the fixture holds on 3.7.1 only");
		machine.execute("M25.1 S1");
		assert.equal(machine.feedHeld, false);
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "processing", "3.7.1": "idle" }));
	});

	test(`${firmware}: M25.1 S1 with a hold and no print ends the hold`, () => {
		const machine = machineIn("idle", firmware);
		machine.execute("M25.1");
		machine.execute("M25.1 S1");
		assert.equal(machine.feedHeld, false);
		assert.equal(machine.om.state.status, "idle");
	});

	// `abort` is the same at both lines: the control here is the idle case and
	// the upper-case case below, not the other firmware.
	test(`${firmware}: abort during a print terminates the print file`, () => {
		const machine = machineIn("mid-print", firmware);
		const jobSeq = machine.seqs.job!;
		const reply = machine.execute("abort");
		assert.equal(reply, "");
		assert.equal(machine.om.state.status, "idle");
		assert.equal(machine.om.job.file, null);
		assert.ok(machine.seqs.job! > jobSeq, "a client that watches seqs.job is told");
	});

	test(`${firmware}: abort with nothing running does nothing`, () => {
		const machine = machineIn("idle", firmware);
		const stateSeq = machine.seqs.state!;
		assert.equal(machine.execute("abort"), "");
		assert.equal(machine.om.state.status, "idle");
		assert.equal(machine.seqs.state, stateSeq);
	});

	test(`${firmware}: abort ends a paused print too`, () => {
		const machine = machineIn("mid-print", firmware);
		machine.execute("M25");
		assert.equal(machine.om.state.status, "paused");
		machine.execute("abort");
		assert.equal(machine.om.state.status, "idle");
		assert.equal(machine.om.job.file, null);
	});

	test(`${firmware}: only a line that BEGINS with the keyword is an abort`, () => {
		// A positive control for the keyword match: these must leave the print
		// alone, or "abort ends the print" above proves nothing about the word.
		for (const line of ["M118 S\"abort\"", "; abort", "M25 ; abort"]) {
			const machine = machineIn("mid-print", firmware);
			machine.execute(line);
			assert.notEqual(machine.om.job.file, null, `${line} is not an abort`);
		}
	});

	test(`${firmware}: over HTTP, the ABORT code for this line shows in rr_model and in DSF's model`, async t => {
		const mock = await startMock({ firmware, scenario: scenarios["mid-print"], dsf: true, requireAuth: false });
		t.after(() => mock.close());
		const key = await mock.connect();
		const statuses = async (): Promise<string[]> => [
			(await mock.getJson("rr_model?key=state&flags=d99vno", key)).result.status,
			(await mock.getJson("rr_model?flags=d99fn", key)).result.state.status,
			(await mock.getJson("machine/model")).state.status,
		];
		assert.deepEqual(await statuses(), ["processing", "processing", "processing"]);
		// What the UI's builder sends at each line (packages/ui control/commands.ts).
		const code = expectAt(firmware, { "3.6.3": "abort", "3.7.1": "M25.1 S1" });
		await mock.getJson(`rr_gcode?gcode=${encodeURIComponent(code)}`, key);
		assert.deepEqual(await statuses(), ["idle", "idle", "idle"]);
	});
}
