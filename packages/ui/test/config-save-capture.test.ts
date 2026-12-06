// GIT_198 review finding 2 — Save's first step (captureScreenGeometry) used to
// copy every mounted screen's whole canvas into the overlay, including rects no
// gesture produced. Each one this browser did not hold before read as its edit
// and overwrote another browser's layout.
//
// Ruling (Gabe, 2026-12-06): "Save writes a card's position only if it differs
// from where the app would put it anyway (its default or its saved spot)."
// Kept apart from config-save-merge.test.ts because it drives the real capture
// and the real canvas record, not the store alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot, createSignal } from "solid-js";
import { FileNotFoundError, type Connector } from "@dwc-ng/connector";
import { createConfigStore, type ConfigStore } from "../src/config/store.ts";
import { openMachineStore, type MachineStore } from "../src/config/machineStore.ts";
import type { SlotRect } from "../src/config/types.ts";
import { captureScreenGeometry, savedScreenLayout, screenList } from "../src/compose/screens.ts";
import { slotsOf, toSlotRect } from "../src/compose/composition.ts";
import { layoutBasis, machineCanvasKeys, readStoredCanvasRecord, writeCanvasState } from "../src/shell/panelCanvas.ts";

type Rects = Record<string, SlotRect>;
type Overlay = Record<string, any>;

interface Browser {
	store: ConfigStore;
	machine: MachineStore;
	conn: Connector;
	/** The overlay of the file on the card. */
	card(): Overlay;
	/** Replace the file on the card, as another browser's Save would. */
	put(overlay: Overlay): void;
	/** The rects the app resolves for a screen: saved where saved, else coded. */
	resolved(screenId: string): Rects;
	/** Put this browser's canvas for a screen at `rects`, as a mount or gestures would leave it. */
	canvas(screenId: string, rects: Rects): void;
	/** What the Save button does (cards/SettingsCards.tsx `save`). */
	save(): Promise<void>;
}

async function inBrowser(initial: Overlay | null, run: (b: Browser) => Promise<void>): Promise<void> {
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
		const wrap = (overlay: Overlay): string => JSON.stringify({ version: 3, machineId: "b.A", overlay });
		let file: string | null = initial === null ? null : wrap(initial);
		const conn = {
			download: async (path: string) => { if (file === null) throw new FileNotFoundError(path); return file; },
			upload: async (_path: string, body: string) => { file = body; },
		} as unknown as Connector;
		await store.loadFromMachine(conn);
		await run({
			store, machine, conn,
			card: () => (JSON.parse(file!) as { overlay: Overlay }).overlay,
			put: overlay => { file = wrap(overlay); },
			resolved: screenId => {
				const entry = screenList(store.config).find(s => s.id === screenId)!;
				const out: Rects = {};
				for (const [id, slot] of slotsOf(entry.def.composition)) out[id] = toSlotRect(slot);
				return out;
			},
			canvas: (screenId, rects) => {
				writeCanvasState(machine, screenId, rects, undefined, layoutBasis(savedScreenLayout(store.config, screenId)));
			},
			save: async () => {
				captureScreenGeometry(store, machine);
				await store.saveToMachine(conn);
			},
		});
		dispose();
	} finally {
		g.localStorage = prior;
	}
}

const down = (rect: SlotRect, rows: number): SlotRect => ({ ...rect, row: rect.row + rows });

test("a browser that moved nothing does not undo a card another browser moved", async () => {
	// The card: settings, and NO layout for the Machine screen.
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		// This browser has the Machine screen open. Its canvas holds every card
		// at the spot the code gives it — nobody dragged anything.
		const coded = b.resolved("machine");
		assert.ok(coded.position !== undefined, "fixture: the Machine screen has a Position card");
		b.canvas("machine", coded);

		// Another browser drags Position down and saves.
		const moved = down(coded.position!, 60);
		b.put({ ...b.card(), screens: { layouts: { machine: { position: moved } } } });

		// This browser changes a colour and presses Save.
		b.store.setThermalColors({ hot: "#ff0000" });
		await b.save();

		assert.equal(b.card().thermalColors.hot, "#ff0000", "fixture: this browser's real edit was written");
		assert.deepEqual(b.card().screens.layouts.machine.position, moved, "the other browser's move is still there");
	});
});

test("a Save with no layout gesture writes no layout at all", async () => {
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		// Every screen has been visited: each canvas holds its screen as coded.
		for (const entry of screenList(b.store.config)) b.canvas(entry.id, b.resolved(entry.id));

		b.store.setThermalColors({ hot: "#ff0000" });
		await b.save();

		assert.equal(b.card().screens, undefined, "no screen gained an entry nobody made");
		assert.equal(b.store.config.screens.layouts.machine, undefined, "and none in this browser's overlay either");
	});
});

test("a dragged card is written, and it is the only one written", async () => {
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		const coded = b.resolved("machine");
		const moved = down(coded.position!, 60);
		b.canvas("machine", { ...coded, position: moved });
		b.store.markLayoutDirty();

		await b.save();

		assert.deepEqual(b.card().screens.layouts.machine, { position: moved });

		// Control: the same Save again changes nothing, and the rect stays.
		await b.save();
		assert.deepEqual(b.card().screens.layouts.machine, { position: moved }, "an unmoved saved card is not removed");
	});
});

test("a saved card dragged back to exactly its coded spot is written at that spot", async () => {
	// The reported case: the overlay already holds a rect for the card, so what
	// the app resolves to is the SAVED rect. The coded spot differs from it,
	// so it is a move like any other and is written as numbers.
	await inBrowser(null, async b => {
		const coded = b.resolved("machine");
		const saved = down(coded.position!, 60);
		b.store.setScreenCard("machine", "position", saved);
		await b.store.saveToMachine(b.conn);

		b.canvas("machine", coded);
		b.store.markLayoutDirty();
		await b.save();

		assert.deepEqual(b.card().screens.layouts.machine, { position: coded.position });
	});
});

test("a custom screen: an unmoved card keeps its saved rect, a moved one is written", async () => {
	await inBrowser(null, async b => {
		const screen = b.store.addScreen("Mine");
		const position = { col: 0, row: 0, colSpan: 156, rowSpan: 103 };
		const console = { col: 0, row: 200, colSpan: 156, rowSpan: 50 };
		b.store.setScreenCard(screen, "position", position);
		b.store.setScreenCard(screen, "console", console);
		await b.store.saveToMachine(b.conn);

		// Another browser moves Console and saves.
		const theirs = b.card();
		theirs.screens.custom[screen].cards.console = down(console, 80);
		b.put(theirs);

		// This browser's canvas still holds both where it saved them; it drags Position.
		b.canvas(screen, { position: down(position, 40), console });
		b.store.markLayoutDirty();
		await b.save();

		assert.deepEqual(b.card().screens.custom[screen].cards, {
			position: down(position, 40),
			console: down(console, 80),
		});
	});
});

test("a card added to a screen in this session is written where it was put", async () => {
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		const id = b.store.addCustomCard("Mine", "spec");
		const rect = { col: 0, row: 900, colSpan: 60, rowSpan: 40 };
		b.store.setScreenCard("machine", id, rect);
		b.canvas("machine", b.resolved("machine"));

		await b.save();

		assert.deepEqual(b.card().screens.layouts.machine, { [id]: rect }, "the new card, and no card nobody moved");
	});
});

test("capture with nothing moved does not make the settings unsaved", async () => {
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		b.canvas("machine", b.resolved("machine"));
		assert.equal(b.store.dirty, false, "fixture: clean after the load");

		captureScreenGeometry(b.store, b.machine);

		assert.equal(b.store.dirty, false);
	});
});

// --- final review: a canvas this browser has not opened since the card changed --

const storedBasis = (b: Browser, screenId: string): string | null =>
	readStoredCanvasRecord(machineCanvasKeys(b.machine, screenId).get("layout")).basis;

test("a canvas left over from before another browser's save is not captured, and is left for the next mount to drop", async () => {
	await inBrowser({ axisRoles: { U: "Z motor 1" } }, async b => {
		// This browser opened the Machine screen once, before anyone saved a layout.
		const coded = b.resolved("machine");
		b.canvas("machine", coded);
		const staleBasis = storedBasis(b, "machine");

		// Another browser moves Position and saves. This browser reloads clean:
		// its overlay and its save base are now that layout.
		const moved = down(coded.position!, 60);
		b.put({ ...b.card(), screens: { layouts: { machine: { position: moved } } } });
		await b.store.loadFromMachine(b.conn);
		assert.deepEqual(b.resolved("machine").position, moved, "fixture: the reload took their layout");
		assert.equal(b.store.dirty, false);

		// It never opens Machine again. It changes a colour and saves.
		b.store.setThermalColors({ hot: "#ff0000" });
		await b.save();

		assert.deepEqual(b.card().screens.layouts.machine, { position: moved }, "their layout stands");
		assert.equal(storedBasis(b, "machine"), staleBasis, "the old canvas is not marked current");
	});
});

test("a drag on a screen whose layout this browser has itself changed since is still captured", async () => {
	await inBrowser(null, async b => {
		// A saved layout for Machine, and a canvas reconciled against it.
		const coded = b.resolved("machine");
		b.store.setScreenCard("machine", "position", down(coded.position!, 60));
		await b.store.saveToMachine(b.conn);
		const dragged = down(b.resolved("machine").position!, 25);
		b.canvas("machine", { ...b.resolved("machine"), position: dragged });
		b.store.markLayoutDirty();

		// This browser then adds a card to that screen: the overlay's layout —
		// and so its basis — changes, by this browser's own act.
		const id = b.store.addCustomCard("Mine", "spec");
		b.store.setScreenCard("machine", id, { col: 0, row: 900, colSpan: 60, rowSpan: 40 });
		assert.notEqual(storedBasis(b, "machine"), layoutBasis(savedScreenLayout(b.store.config, "machine")), "fixture: the canvas no longer names the overlay's layout");

		await b.save();

		assert.deepEqual(b.card().screens.layouts.machine.position, dragged, "the unsaved drag reached the card");
	});
});
