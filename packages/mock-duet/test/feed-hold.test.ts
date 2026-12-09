/**
 * Feed hold (M25.1) and the `held` status at both pinned firmware lines
 * (GIT_244).
 *
 * Every test runs at BOTH versions: the 3.6.3 half is the positive control for
 * the 3.7.1 half and the other way round — a handler that ignored the firmware
 * line fails one of them.
 *
 * Where the expectations come from (none of them from the mock itself):
 *  - 3.7.1 behaviour: the Duet documentation for M24, M25 and M25.1
 *    (reference/3.7/duet-gcode.md) — "While the hold is active the machine
 *    status is held", "M24 only releases the hold", "If the job was paused
 *    before the hold, it stays paused and a second M24 resumes it", "M25 is
 *    rejected while a feed hold is active", "M0 cancels a held job without
 *    pausing it first";
 *  - the M25 refusal text: RRF 3.7.1 src/GCodes/GCodes2.cpp, case 25;
 *  - 3.6.3 has no M25.1 (reference/duet-gcode.md has no such section). RRF
 *    3.6.3 src/GCodes/GCodes2.cpp sends an M-code with a fraction it does not
 *    implement to a macro file of that name, and with no such file answers
 *    "Command is not supported" as a warning (HandleResult).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/machine.ts";
import { scenarios } from "../src/scenarios/index.ts";
import { FIRMWARE_VERSIONS, type FirmwareVersion } from "../src/firmware.ts";
import { startMock } from "./helpers.ts";

function printing(firmware: FirmwareVersion): Machine {
	const machine = new Machine(scenarios["mid-print"], undefined, undefined, undefined, undefined, firmware);
	assert.equal(machine.om.state.status, "processing", "the fixture is a running print");
	return machine;
}

/** What each line is expected to do with the same input. */
function expectAt<T>(firmware: FirmwareVersion, by: Record<FirmwareVersion, T>): T {
	return by[firmware];
}

test("both pinned lines are covered", () => {
	assert.deepEqual([...FIRMWARE_VERSIONS], ["3.6.3", "3.7.1"]);
});

for (const firmware of FIRMWARE_VERSIONS) {
	test(`${firmware}: M25.1 during a print`, () => {
		const machine = printing(firmware);
		const seq = machine.seqs.state!;
		const reply = machine.execute("M25.1");
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "processing", "3.7.1": "held" }));
		assert.equal(reply, expectAt(firmware, { "3.6.3": "Warning: M25.1: Command is not supported", "3.7.1": "" }));
		assert.equal(machine.seqs.state! > seq, expectAt(firmware, { "3.6.3": false, "3.7.1": true }), "seqs.state moves only when the status does");
	});

	test(`${firmware}: M24 after M25.1 carries on printing`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		machine.execute("M24");
		assert.equal(machine.om.state.status, "processing");
	});

	test(`${firmware}: the job does not advance while held`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		const at = machine.om.job.filePosition;
		machine.advance(5_000);
		const moved = machine.om.job.filePosition > at;
		assert.equal(moved, expectAt(firmware, { "3.6.3": true, "3.7.1": false }));
	});

	test(`${firmware}: M25 after M25.1`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		const reply = machine.execute("M25");
		// 3.6.3 was never held, so this is an ordinary pause.
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "paused", "3.7.1": "held" }));
		assert.equal(reply, expectAt(firmware, { "3.6.3": "", "3.7.1": "Error: M25: Cannot pause while a feed hold is active" }));
	});

	test(`${firmware}: a print paused before the hold stays paused after M24, and a second M24 resumes it`, () => {
		const machine = printing(firmware);
		machine.execute("M25");
		assert.equal(machine.om.state.status, "paused");
		machine.execute("M25.1");
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "paused", "3.7.1": "held" }));
		machine.execute("M24");
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "processing", "3.7.1": "paused" }));
		machine.execute("M24");
		assert.equal(machine.om.state.status, "processing");
	});

	test(`${firmware}: M0 after M25.1 cancels the job`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		machine.execute("M0");
		assert.equal(machine.om.state.status, "idle");
		assert.equal(machine.om.job.lastFileCancelled, true);
		// Nothing of the hold is left behind: the next print pauses normally.
		machine.execute("M24");
		assert.equal(machine.om.state.status, "idle");
	});

	test(`${firmware}: M0 while held with no print refuses and keeps the hold`, () => {
		// RRF 3.7.1 src/GCodes/GCodes2.cpp case 0: M0 cancels only a paused
		// print or a held print; otherwise it answers this error and the hold
		// stays (only M24 releases it). 3.6.3 never holds.
		const machine = new Machine(scenarios["idle"], undefined, undefined, undefined, undefined, firmware);
		machine.execute("M25.1");
		const reply = machine.execute("M0");
		assert.equal(reply, expectAt(firmware, { "3.6.3": "", "3.7.1": "Error: M0: Pause the print before attempting to cancel it" }));
		assert.equal(machine.om.state.status, expectAt(firmware, { "3.6.3": "idle", "3.7.1": "held" }));
	});

	test(`${firmware}: a reset ends a hold`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		machine.reset();
		const after = machine.om.state.status;
		machine.execute("M24");
		assert.equal(machine.om.state.status, after, "M24 has no hold to release after a reset");
		assert.notEqual(after, "held");
	});

	test(`${firmware}: pause and resume without a hold are as they always were`, () => {
		const machine = printing(firmware);
		assert.equal(machine.execute("M25"), "");
		assert.equal(machine.om.state.status, "paused");
		assert.equal(machine.execute("M24"), "");
		assert.equal(machine.om.state.status, "processing");
	});

	test(`${firmware}: an emergency stop during a hold reads halted, and M24 does not undo it`, () => {
		const machine = printing(firmware);
		machine.execute("M25.1");
		machine.execute("M112");
		assert.equal(machine.om.state.status, "halted");
		machine.execute("M24");
		assert.equal(machine.om.state.status, "halted");
	});

	// What a client is SERVED: the status is an accessor on the stored model,
	// so each surface that copies the model out has to be shown to read it.
	test(`${firmware}: over HTTP, M25.1 then M24 show in rr_model (full and live) and in DSF's model`, async t => {
		const mock = await startMock({ firmware, scenario: scenarios["mid-print"], dsf: true, requireAuth: false });
		t.after(() => mock.close());
		const key = await mock.connect();
		const statuses = async (): Promise<string[]> => [
			(await mock.getJson("rr_model?key=state&flags=d99vno", key)).result.status,
			(await mock.getJson("rr_model?flags=d99fn", key)).result.state.status,
			(await mock.getJson("machine/model")).state.status,
		];
		assert.deepEqual(await statuses(), ["processing", "processing", "processing"]);

		const before = (await mock.getJson("rr_model?key=seqs", key)).result.state;
		await mock.getJson(`rr_gcode?gcode=${encodeURIComponent("M25.1")}`, key);
		const held = expectAt(firmware, { "3.6.3": "processing", "3.7.1": "held" });
		assert.deepEqual(await statuses(), [held, held, held]);
		const after = (await mock.getJson("rr_model?key=seqs", key)).result.state;
		assert.equal(after > before, expectAt(firmware, { "3.6.3": false, "3.7.1": true }), "a client that watches seqs.state is told");

		await mock.getJson("rr_gcode?gcode=M24", key);
		assert.deepEqual(await statuses(), ["processing", "processing", "processing"]);
	});
}
