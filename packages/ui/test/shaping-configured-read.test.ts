/**
 * #286: when the Shaping screen reads the tool's `tpost<N>.g`.
 *
 * Gabe, 2026-12-09: "the truth needs to be represented, so on screen load we
 * check, after a send, we check, any action that should change the setting on
 * the tool or the file, should check both the tool and the file".
 *
 * The board's half streams in the object model and needs no read. This file is
 * about the FILE's half: one download of the selected tool's macro at each of
 * those moments, and what the screen holds is what the file said — also when
 * that is not what the action meant to leave there.
 *
 * Driven through the REAL service factory against a card that is a map of
 * paths to text. The pure readings are test/shaping-applied-configured.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { shapingService } from "../src/compose/shapingService.ts";
import { cmd } from "../src/control/commands.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import type { MotionState } from "../src/shaping/motionRun.ts";
import { configuredOf, toolMacroPath } from "../src/shaping/toolMacro.ts";
import { stubShapingBase } from "./helpers/shaping.ts";

const settle = async (): Promise<void> => {
	for (let i = 0; i < 8; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
};

const ZVD: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };
const ZVD_LINE = cmd.inputShaping(ZVD);
const EI2_LINE = 'M593 P"ei2" F52 S0.075';

/**
 * A connected two-tool machine whose card is `files`. `readOnly` makes the
 * card accept an upload and keep what it had: the case where what the action
 * meant and what the file says part company.
 */
function machine(files: Record<string, string>, opts: { readOnly?: boolean } = {}) {
	const calls: string[] = [];
	const [connected, setConnected] = createSignal(true);
	const connector = {
		sendCode: async (code: string): Promise<string> => { calls.push(String(code)); return ""; },
		upload: async (path: string, content: string): Promise<void> => {
			calls.push(`upload ${path}`);
			if (opts.readOnly !== true) files[path] = String(content);
		},
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			calls.push(`download ${path}`);
			const text = files[path];
			if (text === undefined) throw new FileNotFoundError(path);
			return text;
		},
		list: async (): Promise<unknown> => [],
	} as unknown as Connector;
	const base = stubShapingBase();
	const om = { om: { tools: [{ number: 0 }, { number: 1 }], boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return { calls, files, setConnected, base: { ...base, connector, connected, om } };
}

const macroReads = (calls: readonly string[], tool: number): number =>
	calls.filter(c => c === `download ${toolMacroPath(tool)}`).length;

test("on load the selected tool's tpost is read once, and no other tool's", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `M116 P0\n${EI2_LINE}\n`, [toolMacroPath(1)]: `${ZVD_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		assert.equal(macroReads(m.calls, 0), 1);
		assert.equal(macroReads(m.calls, 1), 0, "a tool nobody selected costs the board no request");
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE });
		assert.deepEqual(configuredOf(svc.macroFor(0)), { kind: "shaper", type: "ei2", F: 52 });
		assert.equal(svc.macroOpen(0), false, "reading the file does not open the row");
		dispose();
	});
});

test("positive control: a machine that is not connected reads nothing", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		m.setConnected(false);
		const svc = shapingService(m.base);
		await settle();
		assert.deepEqual(m.calls, []);
		assert.deepEqual(svc.macroFor(0), { kind: "unread" });
		dispose();
	});
});

test("selecting another tool reads that tool's tpost", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(1)]: `${ZVD_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "absent" }, "T0 has no macro on this card");
		svc.setTool(1);
		await settle();
		assert.equal(macroReads(m.calls, 1), 1);
		assert.deepEqual(svc.macroFor(1), { kind: "line", line: ZVD_LINE });
		dispose();
	});
});

test("Apply -> Write tpost: the file is read again afterwards, and configured is what it says", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `M116 P0\n${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		await svc.applyShaper(0, ZVD, "macro");
		await settle();
		const upload = m.calls.indexOf(`upload ${toolMacroPath(0)}`);
		assert.notEqual(upload, -1, "the fixture: the macro was written");
		assert.ok(m.calls.lastIndexOf(`download ${toolMacroPath(0)}`) > upload, "a read of the file follows the write");
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: ZVD_LINE });
		assert.deepEqual(m.calls.filter(c => c.startsWith("M593")), [], "writing the file sends the machine no shaper");
		dispose();
	});
});

test("a write the card did not keep shows what the file says, not what was meant", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` }, { readOnly: true });
		const svc = shapingService(m.base);
		await settle();
		await svc.applyShaper(0, ZVD, "macro");
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE }, "the file still holds the old line, and the screen says so");
		dispose();
	});
});

test("Apply -> Send now: the file is read again, and configured does not change", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		await svc.applyShaper(0, ZVD, "send");
		await settle();
		assert.deepEqual(m.calls.filter(c => c.startsWith("M593")), [ZVD_LINE], "the fixture: the shaper was sent");
		assert.equal(macroReads(m.calls, 0), 1, "one check of the file after the send");
		assert.deepEqual(svc.macroFor(0), { kind: "absent" });
		assert.deepEqual(configuredOf(svc.macroFor(0)), { kind: "none" }, "a sent shaper is applied, never configured");
		assert.deepEqual(svc.resultsFor(0).applied, ZVD, "the fixture: the results record has it, and is not what configured reads");
		dispose();
	});
});

const RUNNING: MotionState = { kind: "running", run: "measure", step: 1, steps: 6, label: "X+", captured: 0, expected: 4 };
const ENDED: MotionState = { kind: "ended", run: "measure", outcome: { kind: "done" }, captured: 4, expected: 4, touched: true, shaper: "left-off" };

test("a run that ends reads the file again, and not while it is still moving", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		const slot = svc.beginMotion()!;
		slot.report(RUNNING);
		await settle();
		assert.equal(macroReads(m.calls, 0), 0, "no request to a board that is busy moving");
		m.files[toolMacroPath(0)] = 'M593 P"none"\n';
		slot.report(ENDED);
		await settle();
		assert.equal(macroReads(m.calls, 0), 1);
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: 'M593 P"none"' });
		dispose();
	});
});

test("Reload and RESET each read the file again", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		m.files[toolMacroPath(0)] = `${ZVD_LINE}\n`;
		svc.reload();
		await settle();
		assert.equal(macroReads(m.calls, 0), 1);
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: ZVD_LINE });

		m.calls.length = 0;
		delete m.files[toolMacroPath(0)];
		svc.reset();
		await settle();
		assert.equal(macroReads(m.calls, 0), 1);
		assert.deepEqual(svc.macroFor(0), { kind: "absent" });
		assert.deepEqual(m.calls.filter(c => !c.startsWith("download ")), [], "RESET still sends and writes nothing");
		dispose();
	});
});

test("opening the row costs no second read once the file has been read", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		svc.toggleMacro(0);
		await settle();
		assert.equal(svc.macroOpen(0), true);
		assert.deepEqual(m.calls, []);
		svc.toggleMacro(0);
		assert.equal(svc.macroOpen(0), false);
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE }, "closing the row does not forget the file");
		dispose();
	});
});

test("a read that answers after a later one cannot bring back the older file", async () => {
	await createRoot(async dispose => {
		const waiting: Array<(text: string) => void> = [];
		const m = machine({});
		(m.base.connector as unknown as { download: (path: string) => Promise<string> }).download = (path: string) => {
			if (path !== toolMacroPath(0)) return Promise.reject(new FileNotFoundError(path));
			return new Promise<string>(resolve => { waiting.push(resolve); });
		};
		const svc = shapingService(m.base);
		await settle();
		svc.reload();
		await settle();
		assert.equal(waiting.length, 2, "the fixture: two reads are out");
		waiting[1]!(`${ZVD_LINE}\n`);
		await settle();
		waiting[0]!(`${EI2_LINE}\n`);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: ZVD_LINE });
		dispose();
	});
});

/** Swap the card's `download` for one the test answers by hand, in any order. */
function holdReads(m: ReturnType<typeof machine>): Array<{ readonly path: string; readonly answer: (text: string) => void }> {
	const waiting: Array<{ readonly path: string; readonly answer: (text: string) => void }> = [];
	(m.base.connector as unknown as { download: (path: string) => Promise<string> }).download = (path: string) => {
		if (path !== toolMacroPath(0)) return Promise.reject(new FileNotFoundError(path));
		m.calls.push(`download ${path}`);
		return new Promise<string>(resolve => { waiting.push({ path, answer: resolve }); });
	};
	return waiting;
}

test("a read begun before a disconnect cannot land after it, on that connection or the next", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		const waiting = holdReads(m);
		const svc = shapingService(m.base);
		await settle();
		assert.equal(waiting.length, 1, "the fixture: the first machine's read is out");
		m.setConnected(false);
		await settle();
		waiting[0]!.answer(`${EI2_LINE}\n`);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "unread" }, "the old machine's file is not this screen's any more");

		m.setConnected(true);
		await settle();
		assert.equal(waiting.length, 2, "the fixture: the new connection's read is out");
		assert.deepEqual(svc.macroFor(0), { kind: "reading" }, "and the new connection starts from nothing read");
		waiting[1]!.answer(`${ZVD_LINE}\n`);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: ZVD_LINE });
		dispose();
	});
});

test("positive control: with no disconnect the same slow read does land", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		const waiting = holdReads(m);
		const svc = shapingService(m.base);
		await settle();
		waiting[0]!.answer(`${EI2_LINE}\n`);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE });
		dispose();
	});
});

/** Hold the card's uploads of the tool macro open until the test lets them go. */
function holdMacroUpload(m: ReturnType<typeof machine>): Array<() => void> {
	const release: Array<() => void> = [];
	const connector = m.base.connector as unknown as { upload: (path: string, content: string) => Promise<void> };
	const upload = connector.upload;
	connector.upload = async (path: string, content: string): Promise<void> => {
		if (path === toolMacroPath(0)) await new Promise<void>(resolve => { release.push(resolve); });
		await upload(path, content);
	};
	return release;
}

test("a RESET during Write tpost: configured is a read made after the upload, not the line the app wrote", async () => {
	await createRoot(async dispose => {
		// The card accepts the upload and keeps the old file, so the line the
		// app wrote and the line the file holds are two different lines.
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` }, { readOnly: true });
		const release = holdMacroUpload(m);
		const svc = shapingService(m.base);
		await settle();
		const applying = svc.applyShaper(0, ZVD, "macro");
		await settle();
		assert.equal(release.length, 1, "the fixture: the upload is on the wire");
		svc.reset();
		await settle();
		release[0]!();
		await applying;
		await settle();
		const upload = m.calls.indexOf(`upload ${toolMacroPath(0)}`);
		assert.notEqual(upload, -1, "the fixture: the upload finished");
		assert.ok(m.calls.lastIndexOf(`download ${toolMacroPath(0)}`) > upload, "a read of the file follows the write");
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE }, "what the file says");
		dispose();
	});
});

test("after a Write tpost nothing read before the upload is shown, and one read follows it", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		const release = holdMacroUpload(m);
		const svc = shapingService(m.base);
		await settle();
		const applying = svc.applyShaper(0, ZVD, "macro");
		await settle();
		// From here the card's reads are answered by hand: the one the RESET
		// starts is still out when the upload finishes.
		const waiting = holdReads(m);
		svc.reset();
		await settle();
		assert.equal(waiting.length, 1, "the fixture: RESET's read began while the upload was on the wire");
		m.calls.length = 0;
		release[0]!();
		await applying;
		await settle();
		assert.equal(macroReads(m.calls, 0), 1, "one read after the upload, not two");
		assert.equal(configuredOf(svc.macroFor(0)).kind, "pending", "nothing is configured until that read answers");
		waiting[0]!.answer(`${EI2_LINE}\n`);
		await settle();
		assert.equal(configuredOf(svc.macroFor(0)).kind, "pending", "a read begun before the upload finished is not it");
		waiting[1]!.answer(`${ZVD_LINE}\n`);
		await settle();
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: ZVD_LINE });
		dispose();
	});
});
