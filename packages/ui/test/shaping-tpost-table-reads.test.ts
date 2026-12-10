/**
 * #286: which `tpost<N>.g` files the Shaping screen reads for its tools table,
 * and when; and the comment line SAVE writes for it.
 *
 * Gabe, 2026-12-10: "back in the table should be values written to the tpost
 * file. if you need extra info to populate it, put it in the tpost file as a
 * comment". The approved design: the page reads EVERY tool's tpost, on screen
 * load, on reconnect, on Reload, and the saved tool's again after SAVE. One
 * at a time, and never on a timer.
 *
 * Driven through the REAL service factory against a card that is a map of
 * paths to text. The pure half is test/shaping-tpost-table.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { shapingService } from "../src/compose/shapingService.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { findShapingNote, toolMacroPath, toolRowOf } from "../src/shaping/toolMacro.ts";
import { measuredUnder, prototypeFingerprint, stubShapingBase } from "./helpers/shaping.ts";

const settle = async (): Promise<void> => {
	for (let i = 0; i < 12; i++) await new Promise<void>(resolve => { setImmediate(resolve); });
};

const ZVD: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };
const EI2_LINE = 'M593 P"ei2" F52 S0.075';
const NOTE = "; dwc-ng shaping: X 16.9Hz z0.051, Y 17.6Hz z0.052, measured 2026-12-10";

/** A connected machine with `tools` tools whose card is `files`. Downloads
 *  can be held, so a test can see how many are out at once. */
function machine(files: Record<string, string>, tools = 4) {
	const calls: string[] = [];
	const [connected, setConnected] = createSignal(true);
	let out = 0;
	let mostOut = 0;
	let hold: Array<() => void> | null = null;
	const connector = {
		sendCode: async (code: string): Promise<string> => { calls.push(String(code)); return ""; },
		upload: async (path: string, content: string): Promise<void> => {
			calls.push(`upload ${path}`);
			files[path] = String(content);
		},
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			calls.push(`download ${path}`);
			out++;
			mostOut = Math.max(mostOut, out);
			try {
				if (hold !== null) await new Promise<void>(resolve => { hold!.push(resolve); });
				const text = files[path];
				if (text === undefined) throw new FileNotFoundError(path);
				return text;
			} finally {
				out--;
			}
		},
		list: async (): Promise<unknown> => [],
	} as unknown as Connector;
	const base = stubShapingBase();
	const om = { om: { tools: Array.from({ length: tools }, (_, number) => ({ number })), boards: [{ firmwareVersion: "3.7.1" }] } } as unknown as typeof base.om;
	return {
		calls, files, setConnected,
		base: { ...base, connector, connected, om },
		mostOut: (): number => mostOut,
		hold: (): void => { hold = []; },
		/** Answer the downloads held so far, one at a time, until none is left. */
		drain: async (): Promise<void> => {
			for (let i = 0; i < 50 && hold !== null && hold.length > 0; i++) {
				hold.shift()!();
				await settle();
			}
			hold = null;
		},
	};
}

/** Only the tpost downloads: the results files are read on load as well. */
const tpostReads = (calls: readonly string[]): string[] => calls.filter(c => /^download .*tpost\d+\.g$/.test(c));
const readsOf = (calls: readonly string[], tool: number): number => calls.filter(c => c === `download ${toolMacroPath(tool)}`).length;

test("on load every tool's tpost is read once, and each row holds its own file", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${NOTE}\n${EI2_LINE}\n`, [toolMacroPath(2)]: "M116 P2\n" });
		const svc = shapingService(m.base);
		await settle();
		assert.deepEqual([0, 1, 2, 3].map(n => readsOf(m.calls, n)), [1, 1, 1, 1]);
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: EI2_LINE, note: NOTE });
		assert.deepEqual(svc.macroFor(1), { kind: "absent" });
		assert.deepEqual(svc.macroFor(2), { kind: "no-line" });
		assert.equal(toolRowOf(svc.macroFor(0)).kind, "shaper");
		assert.equal(toolRowOf(svc.macroFor(3)).kind, "none");
		dispose();
	});
});

test("the reads go out one at a time: the board never has two tpost downloads at once", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		m.hold();
		shapingService(m.base);
		await settle();
		await m.drain();
		await settle();
		assert.equal(tpostReads(m.calls).length, 4, "the fixture: all four were asked for");
		// The selected tool's check and the other tools' walk are two readers:
		// at most one of each is out.
		assert.ok(m.mostOut() <= 3, `${m.mostOut()} downloads were out at once`);
		const others = tpostReads(m.calls).filter(c => c !== `download ${toolMacroPath(0)}`);
		assert.deepEqual(others, [1, 2, 3].map(n => `download ${toolMacroPath(n)}`), "the other tools are read in order");
		dispose();
	});
});

test("positive control: a machine that is not connected reads no tpost", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(1)]: `${EI2_LINE}\n` });
		m.setConnected(false);
		const svc = shapingService(m.base);
		await settle();
		assert.deepEqual(tpostReads(m.calls), []);
		assert.deepEqual(svc.macroFor(1), { kind: "unread" });
		dispose();
	});
});

test("Reload reads every tool's tpost again, and a reconnect does too", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		m.files[toolMacroPath(3)] = `${EI2_LINE}\n`;

		svc.reload();
		await settle();
		assert.deepEqual([0, 1, 2, 3].map(n => readsOf(m.calls, n)), [1, 1, 1, 1], "Reload");
		assert.deepEqual(svc.macroFor(3), { kind: "line", line: EI2_LINE }, "a file made by hand shows after Reload");

		m.calls.length = 0;
		m.setConnected(false);
		await settle();
		assert.deepEqual(svc.macroFor(3), { kind: "unread" }, "a new connection may be another machine");
		m.setConnected(true);
		await settle();
		assert.deepEqual([0, 1, 2, 3].map(n => readsOf(m.calls, n)), [1, 1, 1, 1], "reconnect");
		dispose();
	});
});

test("nothing reads a tpost on a timer: a settled screen asks for none", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		shapingService(m.base);
		await settle();
		m.calls.length = 0;
		await new Promise<void>(resolve => { setTimeout(resolve, 60); });
		await settle();
		assert.deepEqual(tpostReads(m.calls), []);
		dispose();
	});
});

test("selecting another tool reads that tool's file and no other", async () => {
	await createRoot(async dispose => {
		const m = machine({});
		const svc = shapingService(m.base);
		await settle();
		m.calls.length = 0;
		svc.setTool(2);
		await settle();
		assert.deepEqual(tpostReads(m.calls), [`download ${toolMacroPath(2)}`]);
		dispose();
	});
});

/* ------------------------------------------------------------- SAVE */

/** T1 measured on 2026-12-10, in the store and not on the card. */
function measure(svc: ReturnType<typeof shapingService>, tool: number): void {
	const under = measuredUnder();
	const provenance = under.kind === "measured" ? { ...under, at: "2026-12-10T09:14:02" } : under;
	svc.store.setMeasurement(tool, { fingerprint: prototypeFingerprint(), captures: [], provenance });
}

test("SAVE for a tool that is NOT the selected one: its file gets the line and the comment, and its row is read again", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(1)]: `; tpost1\n${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		measure(svc, 1);
		const fp = prototypeFingerprint();
		m.calls.length = 0;

		await svc.applyShaper(1, ZVD, "macro");
		await settle();

		const text = m.files[toolMacroPath(1)]!;
		const note = findShapingNote(text);
		assert.notEqual(note, null, "the comment was written");
		assert.match(note!, new RegExp(`X ${fp.X!.f.toFixed(1)}Hz z${fp.X!.zeta.toFixed(3)}`));
		assert.match(note!, /measured 2026-12-10$/);
		assert.equal(text.split("dwc-ng shaping:").length - 1, 1);
		const upload = m.calls.indexOf(`upload ${toolMacroPath(1)}`);
		assert.ok(m.calls.lastIndexOf(`download ${toolMacroPath(1)}`) > upload, "T1's file is read again after the write, though T0 is selected");
		const row = toolRowOf(svc.macroFor(1));
		assert.equal(row.kind === "shaper" ? row.type : row.kind, "zvd");
		assert.equal(row.kind === "shaper" && row.X !== null, true, "and the row shows the measured X the file now states");
		assert.equal(readsOf(m.calls, 2) + readsOf(m.calls, 3), 0, "no other tool's file is asked for");
		dispose();
	});
});

test("SAVE for a tool with no measurement writes no comment, and removes a stale one", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${NOTE}\n${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		await svc.applyShaper(0, ZVD, "macro");
		await settle();
		assert.equal(findShapingNote(m.files[toolMacroPath(0)]!), null);
		assert.deepEqual(svc.macroFor(0), { kind: "line", line: 'M593 P"zvd" F40 S0.1' });
		dispose();
	});
});

test("Send writes no file: the comment is SAVE's alone", async () => {
	await createRoot(async dispose => {
		const m = machine({ [toolMacroPath(0)]: `${EI2_LINE}\n` });
		const svc = shapingService(m.base);
		await settle();
		measure(svc, 0);
		m.calls.length = 0;
		await svc.applyShaper(0, ZVD, "send");
		await settle();
		assert.deepEqual(m.calls.filter(c => c.startsWith("upload")), []);
		assert.equal(findShapingNote(m.files[toolMacroPath(0)]!), null);
		dispose();
	});
});
