// GIT_198 review finding 2 — Save's first step (captureScreenGeometry) copies
// every mounted screen's whole canvas into the overlay, including rects no
// gesture produced. Each one this browser did not hold before reads as its
// edit. Kept apart from config-save-merge.test.ts because it drives the real
// capture and the real canvas record, not the store alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { FileNotFoundError, type Connector } from "@dwc-ng/connector";
import { createConfigStore } from "../src/config/store.ts";
import { openMachineStore, type MachineStore } from "../src/config/machineStore.ts";
import { CONFIG_FILE, type SlotRect } from "../src/config/types.ts";
import { captureScreenGeometry, savedScreenLayout, screenList } from "../src/compose/screens.ts";
import { slotsOf, toSlotRect } from "../src/compose/composition.ts";
import { layoutBasis, writeCanvasState } from "../src/shell/panelCanvas.ts";

// OPEN — this test FAILS today and is marked `todo` so the suite still passes.
// It is the reproduction of a confirmed defect, not coverage. The fix is not
// in #198's hands: telling a rect the operator placed from one the canvas
// merely holds is #146's unanswered blocking question ("What counts as
// moved?", docs/superpowers/specs/2026-08-28-record-edits-not-state.md). When
// that is ruled and built, drop the `todo` — this must then pass as written.
test("a browser that moved nothing does not undo a card another browser moved", { todo: "blocked on #146: what counts as moved" }, async () => {
	const backing = new Map<string, string>();
	const g = globalThis as { localStorage?: unknown };
	const prior = g.localStorage;
	g.localStorage = {
		getItem: (k: string) => backing.get(k) ?? null,
		setItem: (k: string, v: string) => void backing.set(k, v),
		removeItem: (k: string) => void backing.delete(k),
		get length() { return backing.size; },
		key: (i: number) => [...backing.keys()][i] ?? null,
	};
	try {
		const machine = openMachineStore({ kind: "board", uniqueId: "A" });
		let dispose = (): void => undefined;
		const store = createRoot(d => {
			dispose = d;
			const [ms] = createSignal<MachineStore | null>(machine);
			return createConfigStore({ machineStore: ms });
		});

		// The card: settings, and NO layout for the Machine screen.
		let file: string | null = JSON.stringify({ version: 3, machineId: "b.A", overlay: { axisRoles: { U: "Z motor 1" } } });
		const conn = {
			download: async (path: string) => { if (file === null) throw new FileNotFoundError(path); return file; },
			upload: async (_path: string, body: string) => { file = body; },
		} as unknown as Connector;
		await store.loadFromMachine(conn);

		// This browser has the Machine screen open. Its canvas holds every card
		// at the spot the code gives it — nobody dragged anything.
		const entry = screenList(store.config).find(s => s.id === "machine")!;
		const coded: Record<string, SlotRect> = {};
		for (const [id, slot] of slotsOf(entry.def.composition)) coded[id] = toSlotRect(slot);
		assert.ok(coded.position !== undefined, "fixture: the Machine screen has a Position card");
		writeCanvasState(machine, "machine", coded, undefined, layoutBasis(savedScreenLayout(store.config, "machine")));

		// Another browser drags Position down and saves. Its Save captured its
		// whole screen too, so the file now names every card.
		const moved = { ...coded.position!, row: coded.position!.row + 60 };
		const theirs = JSON.parse(file) as { overlay: Record<string, any> };
		theirs.overlay.screens = { layouts: { machine: { ...coded, position: moved } } };
		file = JSON.stringify(theirs);

		// This browser changes a colour and presses Save (cards/SettingsCards.tsx `save`).
		store.setThermalColors({ hot: "#ff0000" });
		captureScreenGeometry(store, machine);
		await store.saveToMachine(conn);

		const saved = (JSON.parse(file!) as { overlay: Record<string, any> }).overlay;
		assert.equal(saved.thermalColors.hot, "#ff0000", "fixture: this browser's real edit was written");
		assert.deepEqual(saved.screens.layouts.machine.position, moved, "the other browser's move is still there");
		assert.equal(CONFIG_FILE.length > 0, true);
		dispose();
	} finally {
		g.localStorage = prior;
	}
});
