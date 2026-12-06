// GIT_198 — Save to machine is a read-modify-write: it reads the file that is
// on the card, applies THIS browser's edits to it, and writes the result. It
// never uploads its own in-memory overlay as if that were the whole document.
//
// Every fixture here models the BAD state on purpose (memory: "a fake must
// model the bad state"): the card holds keys this browser never loaded. A
// fixture whose load brings the whole file into memory is green before the
// fix and proves nothing — the ticket rejects that test by name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRoot, createSignal } from "solid-js";
import { FileNotFoundError, type Connector } from "@dwc-ng/connector";
import { createConfigStore, type ConfigStore } from "../src/config/store.ts";
import { openMachineStore, type MachineStore } from "../src/config/machineStore.ts";
import { CONFIG_FILE, type CustomCardId } from "../src/config/types.ts";
import { createMockServer } from "../../mock-duet/src/server.ts";
import { DsfConnector, PollConnector } from "@dwc-ng/connector/testing";

const RECT = { col: 156, row: 307, colSpan: 156, rowSpan: 110 };
const SEED_CARD = "c-seed" as CustomCardId;

/**
 * A scratch localStorage that stays installed across `await`s. The shared
 * helper (helpers/localStorage.ts) restores at the first await by design;
 * these tests model a reload, so the store's own caches must survive one.
 * Safe here because every test in this file awaits its body, and node:test
 * runs one file's tests in series.
 */
async function inBrowser(body: () => Promise<void>): Promise<void> {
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
	try { await body(); } finally { g.localStorage = prior; }
}

/** One browser tab pointed at one board. `dispose` models closing the tab. */
function boot(uniqueId: string): { store: ConfigStore; dispose: () => void } {
	let dispose = (): void => undefined;
	const store = createRoot(d => {
		dispose = d;
		const [ms] = createSignal<MachineStore | null>(openMachineStore({ kind: "board", uniqueId }));
		return createConfigStore({ machineStore: ms });
	});
	return { store, dispose };
}

interface CardFile { version: number; machineId?: string; overlay: Record<string, any> }

/** The SD card: one file, replaced wholesale by upload — like the board. */
function sdCard(initial: CardFile | null) {
	const state = {
		text: initial === null ? null : JSON.stringify(initial) as string | null,
		uploads: [] as string[],
		downloads: 0,
		failRead: null as Error | null,
	};
	const conn = {
		download: async (path: string) => {
			assert.equal(path, CONFIG_FILE);
			state.downloads++;
			if (state.failRead !== null) throw state.failRead;
			if (state.text === null) throw new FileNotFoundError(path);
			return state.text;
		},
		upload: async (path: string, body: string) => {
			assert.equal(path, CONFIG_FILE);
			state.uploads.push(body);
			state.text = body;
		},
	} as unknown as Connector;
	return {
		conn, state,
		file: (): CardFile => JSON.parse(state.text ?? "null") as CardFile,
		/** Another browser (or a re-seed) replaces the file behind our back. */
		put: (doc: CardFile): void => { state.text = JSON.stringify(doc); },
	};
}

/** A file written for board A holding one custom card: definition AND placement. */
const seededFor = (machineId: string): CardFile => ({
	version: 3,
	machineId,
	overlay: {
		axisRoles: { U: "Z motor 1" },
		macros: { autoConfirmRun: true },
		cards: { [SEED_CARD]: { name: "Beeper", spec: "beep" } },
		screens: { layouts: { machine: { [SEED_CARD]: RECT } } },
	},
});

// --- tests 1 + 2: the wipe, through each drop route separately ---------------

test("dirty-guard route, nothing loaded: Save keeps the card's keys this browser never loaded", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		// Unsaved work in BOTH halves, so loadFromMachine stops at the dirty
		// guard and loads neither half of the file.
		store.setThermalColors({ hot: "#ff0000" });
		store.setAxisRole("C", "Coupler");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		assert.equal(store.config.cards[SEED_CARD], undefined, "fixture: the seeded card is NOT in memory");
		assert.equal(store.config.axisRoles.U, undefined, "fixture: the file's machine half is NOT in memory");

		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.deepEqual(saved.cards[SEED_CARD], { name: "Beeper", spec: "beep" }, "the card definition survives");
		assert.deepEqual(saved.screens.layouts.machine[SEED_CARD], RECT, "its placement survives");
		assert.equal(saved.axisRoles.U, "Z motor 1", "an unloaded machine key survives");
		assert.equal(saved.macros.autoConfirmRun, true, "an unloaded person key survives");
		assert.equal(saved.thermalColors.hot, "#ff0000", "this browser's person edit is written");
		assert.equal(saved.axisRoles.C, "Coupler", "this browser's machine edit is written");
		assert.equal(card.file().machineId, "b.A");
		dispose();
	});
});

test("dirty-guard route, person half withheld: Save keeps the definition AND the placement of a card this browser cannot see", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		// A person-only edit: the machine half loads, the person half does not.
		store.setThermalColors({ hot: "#ff0000" });
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		assert.equal(store.config.axisRoles.U, "Z motor 1", "fixture: the machine half DID load");
		assert.equal(store.config.cards[SEED_CARD], undefined, "fixture: the card definition did NOT");

		// What the Save button does first (captureScreenGeometry): rebuild the
		// screen's record from the cards this browser can show. It cannot show
		// the seeded card, so the rebuilt record does not name it.
		store.replaceAllScreenCards("machine", { position: { col: 0, row: 0, colSpan: 156, rowSpan: 103 } });
		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.deepEqual(saved.cards[SEED_CARD], { name: "Beeper", spec: "beep" }, "the definition survives");
		assert.deepEqual(saved.screens.layouts.machine[SEED_CARD], RECT, "the placement survives");
		assert.deepEqual(saved.screens.layouts.machine.position, { col: 0, row: 0, colSpan: 156, rowSpan: 103 });
		dispose();
	});
});

// A file written for another board (Gabe, 2026-12-06): "Personal settings travel
// freely. Machine settings from another board are used only after you press
// Adopt. Save keeps the other board's machine part untouched and does not
// claim it."

/** The seeded file, plus a field in its machine half that this build does not know. */
const otherBoardsFile = (stamp: string | null = "b.OTHER"): CardFile => {
	const file = seededFor("x");
	if (stamp === null) delete file.machineId; else file.machineId = stamp;
	file.overlay.bed = { futureKnob: 7 };
	return file;
};
/** The machine part of a file's overlay, as written. */
const machinePart = (file: CardFile): unknown => ({
	axisRoles: file.overlay.axisRoles,
	bed: file.overlay.bed,
	layouts: file.overlay.screens?.layouts,
});

test("another board's file, no Adopt and no Clear: Save merges the personal half, keeps the machine half and the stamp, and says so", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		const before = machinePart(card.file());
		await store.loadFromMachine(card.conn);
		const claimed = (): unknown => store.meta.claimedProfile;
		assert.notEqual(claimed(), null, "fixture: the file loaded CLAIMED");
		store.setAxisRole("C", "Coupler");
		store.setThermalColors({ hot: "#ff0000" });

		const result = await store.saveToMachine(card.conn);

		const saved = card.file();
		assert.equal(card.state.uploads.length, 1, "not refused");
		assert.equal(saved.machineId, "b.OTHER", "the file still belongs to the other board");
		assert.deepEqual(machinePart(saved), before, "its machine half is exactly as it was read");
		assert.equal(saved.overlay.thermalColors.hot, "#ff0000", "this browser's personal edit is written");
		assert.equal(saved.overlay.macros.autoConfirmRun, true, "a personal key of the file is kept");
		assert.deepEqual(saved.overlay.cards[SEED_CARD], { name: "Beeper", spec: "beep" });
		assert.match(result.note ?? "", /another board/);
		assert.match(result.note ?? "", /Adopt or Clear/);
		assert.equal(store.config.axisRoles.C, "Coupler", "this board's own machine edit is still in effect here");
		assert.equal(store.config.axisRoles.U, undefined, "Save does not adopt");
		assert.notEqual(claimed(), null, "the claim is still there to rule on");
		dispose();
	});
});

test("after that Save, the next clean load on this board still holds the file for Adopt or Clear", async () => {
	await inBrowser(async () => {
		const first = boot("A");
		const card = sdCard(otherBoardsFile());
		await first.store.loadFromMachine(card.conn);
		// Personal edits only: a machine edit would be kept back, stay unsaved,
		// and make the next load a dirty one (its own test, below).
		first.store.setThermalColors({ hot: "#ff0000" });
		await first.store.saveToMachine(card.conn);
		assert.equal(first.store.dirty, false, "fixture: the next load is a clean one");
		first.dispose();

		const { store, dispose } = boot("A");
		await store.loadFromMachine(card.conn);
		assert.notEqual(store.meta.claimedProfile, null, "still claimed");
		assert.equal(store.config.axisRoles.U, undefined, "the other board's machine half is NOT in effect");
		assert.equal(store.config.thermalColors.hot, "#ff0000", "the personal half travelled");
		assert.equal(card.file().machineId, "b.OTHER");
		dispose();
	});
});

test("another board's file the load never showed: Save keeps its machine half, and raises the claim so it can be ruled on", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ hot: "#ff0000" });
		store.setAxisRole("C", "Coupler");
		const card = sdCard(otherBoardsFile());
		const before = machinePart(card.file());
		await store.loadFromMachine(card.conn);
		const claimed = (): { writtenFor: string | null } | null => store.meta.claimedProfile;
		assert.equal(claimed(), null, "fixture: the dirty guard returned before any claim was raised");

		const result = await store.saveToMachine(card.conn);

		assert.deepEqual(machinePart(card.file()), before);
		assert.equal(card.file().machineId, "b.OTHER");
		assert.match(result.note ?? "", /Adopt or Clear/);
		assert.equal(claimed()?.writtenFor, "b.OTHER", "Adopt and Clear are now on offer");
		dispose();
	});
});

test("another board's file, after Adopt: Save writes the adopted profile under this board's stamp", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		store.adoptClaimedProfile();
		store.setAxisRole("C", "Coupler");

		const result = await store.saveToMachine(card.conn);

		const saved = card.file();
		assert.equal(saved.machineId, "b.A");
		assert.deepEqual(saved.overlay.axisRoles, { U: "Z motor 1", C: "Coupler" });
		assert.deepEqual(saved.overlay.screens.layouts.machine[SEED_CARD], RECT);
		assert.equal(saved.overlay.bed.futureKnob, 7, "a field this build does not know is kept");
		assert.equal(result.note, null);

		const next = boot("A");
		await next.store.loadFromMachine(card.conn);
		assert.equal(next.store.meta.claimedProfile, null);
		assert.equal(next.store.config.axisRoles.U, "Z motor 1");
		next.dispose();
		dispose();
	});
});

test("another board's file, after Clear: this board's machine half replaces the file's, under this board's stamp", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		store.clearClaimedProfile();
		store.setAxisRole("C", "Coupler");

		const result = await store.saveToMachine(card.conn);

		const saved = card.file();
		assert.equal(saved.machineId, "b.A");
		assert.deepEqual(saved.overlay.axisRoles, { C: "Coupler" }, "the other board's role is gone, ours is there");
		assert.equal(saved.overlay.screens, undefined, "and so is its layout");
		assert.equal(saved.overlay.macros.autoConfirmRun, true, "the personal half is merged, not replaced");
		assert.deepEqual(saved.overlay.cards[SEED_CARD], { name: "Beeper", spec: "beep" });
		assert.equal(result.note, null);
		dispose();
	});
});

test("a ruling is about the file it was made on: a third board's file is kept", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		store.clearClaimedProfile();
		store.setAxisRole("C", "Coupler");
		card.put(otherBoardsFile("b.THIRD"));
		const before = machinePart(card.file());

		const result = await store.saveToMachine(card.conn);

		assert.equal(card.file().machineId, "b.THIRD");
		assert.deepEqual(machinePart(card.file()), before);
		assert.match(result.note ?? "", /another board/);
		dispose();
	});
});

test("a file with no stamp and no ruling: Save writes nothing; after Clear it writes under this board's stamp", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile(null));
		await store.loadFromMachine(card.conn);
		const claimed = (): unknown => store.meta.claimedProfile;
		assert.notEqual(claimed(), null, "fixture: a v3 file with no stamp loads CLAIMED");
		store.setThermalColors({ hot: "#ff0000" });

		await assert.rejects(store.saveToMachine(card.conn), /Adopt or Clear/);
		assert.equal(card.state.uploads.length, 0, "there is no stamp to keep, and none may be invented");
		assert.equal(store.dirty, true);

		store.clearClaimedProfile();
		await store.saveToMachine(card.conn);
		assert.equal(card.file().machineId, "b.A");
		assert.equal(card.file().overlay.thermalColors.hot, "#ff0000");
		dispose();
	});
});

test("this board's own file: the machine edit is written and nothing is said", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile("b.A"));
		await store.loadFromMachine(card.conn);
		store.setAxisRole("C", "Coupler");

		const result = await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.axisRoles, { U: "Z motor 1", C: "Coupler" });
		assert.equal(result.note, null);
		dispose();
	});
});

// --- test 3: concurrent modification ------------------------------------------

test("another browser saved between our load and our save: both sets of changes are in the file", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		assert.equal(store.dirty, false);

		// The other browser: adds a card, changes a setting, removes a role.
		const theirs = seededFor("b.A");
		theirs.overlay.cards["c-other"] = { name: "Theirs", spec: "x" };
		theirs.overlay.macros = { autoConfirmRun: false };
		theirs.overlay.sensorNames = { "analog.0": "Chamber" };
		delete theirs.overlay.axisRoles;
		card.put(theirs);

		// This browser: one unrelated edit.
		store.setThermalColors({ cold: "#000011" });
		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.deepEqual(saved.cards["c-other"], { name: "Theirs", spec: "x" }, "their new card is kept");
		assert.equal(saved.macros.autoConfirmRun, false, "their change to a key we did not touch is kept");
		assert.equal(saved.sensorNames["analog.0"], "Chamber");
		assert.equal(saved.axisRoles, undefined, "their removal of a key we did not touch is kept");
		assert.equal(saved.thermalColors.cold, "#000011", "our edit is written");
		assert.deepEqual(saved.cards[SEED_CARD], { name: "Beeper", spec: "beep" });
		dispose();
	});
});

test("both browsers changed the same setting: this browser's edit is the one written, nothing else of theirs is lost", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		const theirs = seededFor("b.A");
		theirs.overlay.axisRoles = { U: "Theirs", V: "Z motor 2" };
		card.put(theirs);

		store.setAxisRole("U", "Ours");
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.axisRoles, { U: "Ours", V: "Z motor 2" });
		dispose();
	});
});

// --- one card is one value: last save wins, whole card -------------------------

test("the same card moved in two browsers: this browser's placement is written whole, no mixed rect", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		// They move it DOWN (row). We move it RIGHT (col). Field by field these
		// do not collide — which is exactly how a rect nobody chose gets made.
		const theirs = seededFor("b.A");
		theirs.overlay.screens.layouts.machine[SEED_CARD] = { ...RECT, row: 999, orientation: "vertical" };
		card.put(theirs);

		store.setScreenCard("machine", SEED_CARD, { ...RECT, col: 0 });
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.screens.layouts.machine[SEED_CARD], { ...RECT, col: 0 });
		dispose();
	});
});

test("a card only the other browser moved keeps their placement whole", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		const theirs = seededFor("b.A");
		theirs.overlay.screens.layouts.machine[SEED_CARD] = { ...RECT, row: 999 };
		card.put(theirs);

		store.setThermalColors({ hot: "#ff0000" });
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.screens.layouts.machine[SEED_CARD], { ...RECT, row: 999 });
		dispose();
	});
});

test("a dock sensor changed in two browsers is one value too", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const seed = seededFor("b.A");
		seed.overlay.dockSensors = { "0": { gpIn: 10 } };
		const card = sdCard(seed);
		await store.loadFromMachine(card.conn);
		const theirs = structuredClone(seed);
		theirs.overlay.dockSensors["0"] = { gpIn: 10, inverted: true };
		card.put(theirs);

		store.setDockSensor(0, { gpIn: 4 });
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.dockSensors["0"], { gpIn: 4 }, "not { gpIn: 4, inverted: true }");
		dispose();
	});
});

// --- fields this app version does not know survive a Save ----------------------

/** A file as a NEWER build of the same config version would write it. */
function newerBuildFile(): CardFile & Record<string, unknown> {
	const doc = seededFor("b.A") as CardFile & Record<string, unknown>;
	doc.writtenBy = { build: "9.9.9" };                                   // beside version/overlay
	doc.overlay.futureSection = { a: [1, { b: 2 }], c: null };            // a whole unknown section
	doc.overlay.thermalColors = { hot: "#ff0000", glow: "#ffffff" };      // unknown key in a known section
	doc.overlay.cards[SEED_CARD].icon = "bell";                           // unknown key in a known record
	doc.overlay.macros.confirmStyle = { kind: "hold", ms: 800 };
	doc.overlay.pins = [{ id: "p1", command: "M106 S255", enabled: true, colour: "#00ff00" }];
	doc.overlay.screens.futureScreens = { x: 1 };
	doc.overlay.axisRoles.Q = 42;                                         // a known key holding a value we reject
	return doc;
}

test("a clean browser saves one edit: every field it does not know is still in the file", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const original = newerBuildFile();
		const card = sdCard(original);
		await store.loadFromMachine(card.conn);

		store.setAxisRole("C", "Coupler");
		await store.saveToMachine(card.conn);

		const expected = structuredClone(original);
		expected.overlay.axisRoles.C = "Coupler";
		assert.deepEqual(card.file(), expected, "the file, plus this browser's one edit, and nothing else changed");
		dispose();
	});
});

test("a dirty browser that loaded nothing: unknown fields survive that Save too", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ cold: "#000011" });
		store.setAxisRole("C", "Coupler");
		const original = newerBuildFile();
		const card = sdCard(original);
		await store.loadFromMachine(card.conn);

		await store.saveToMachine(card.conn);

		const expected = structuredClone(original);
		expected.overlay.axisRoles.C = "Coupler";
		expected.overlay.thermalColors.cold = "#000011";
		assert.deepEqual(card.file(), expected);
		dispose();
	});
});

test("removing a known key still removes it from a newer build's file, and leaves the unknown ones", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const original = newerBuildFile();
		// The newer build also keeps something inside the card's placement.
		original.overlay.screens.layouts.machine[SEED_CARD] = { ...RECT, tint: "amber" };
		const card = sdCard(original);
		await store.loadFromMachine(card.conn);

		store.resetSection("thermalColors");
		store.removeCustomCard(SEED_CARD);
		store.replaceAllScreenCards("machine", { position: { col: 0, row: 0, colSpan: 156, rowSpan: 103 } });
		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.deepEqual(saved.thermalColors, { glow: "#ffffff" }, "the known colour is reset; the unknown key is not ours to remove");
		assert.equal(saved.cards, undefined, "a deleted card goes whole, unknown fields included");
		assert.equal(saved.screens.layouts.machine[SEED_CARD], undefined, "and so does its placement");
		assert.deepEqual(saved.futureSection, original.overlay.futureSection);
		dispose();
	});
});

// --- test 4: the read-back fails ------------------------------------------------

test("the read-back fails: Save writes nothing and says so", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const original = seededFor("b.A");
		const card = sdCard(original);
		await store.loadFromMachine(card.conn);
		store.setThermalColors({ hot: "#ff0000" });
		const backupsBefore = store.snapshots.length;

		card.state.failRead = new Error("HTTP 503");
		await assert.rejects(
			store.saveToMachine(card.conn),
			(err: Error) => /Could not read the saved layout from the printer/.test(err.message) && /not saved/.test(err.message),
		);
		assert.equal(card.state.uploads.length, 0, "nothing written");
		assert.deepEqual(card.file(), original);
		assert.equal(store.dirty, true, "the work is still unsaved");
		assert.equal(store.snapshots.length, backupsBefore, "no backup row for a save that did not happen");
		assert.equal(store.lastSaved, null);

		// Positive control: the same store, the same edit, a card that can be
		// read — the observer above could have seen an upload.
		card.state.failRead = null;
		await store.saveToMachine(card.conn);
		assert.equal(card.state.uploads.length, 1);
		assert.equal(store.dirty, false);
		dispose();
	});
});

test("a file that is there but cannot be understood: Save refuses rather than replace it", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ hot: "#ff0000" });
		const card = sdCard(null);
		card.state.text = JSON.stringify({ version: 99, overlay: { future: true } });

		await assert.rejects(store.saveToMachine(card.conn), /not saved/);
		assert.equal(card.state.uploads.length, 0);
		dispose();
	});
});

test("no file on the card: Save writes this browser's settings, after ONE read", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ hot: "#ff0000" });
		const card = sdCard(null);

		await store.saveToMachine(card.conn);

		assert.equal(card.state.downloads, 1, "one read-back per save — the board's server is weak");
		assert.equal(card.state.uploads.length, 1);
		assert.deepEqual(card.file(), { version: 3, machineId: "b.A", overlay: { thermalColors: { hot: "#ff0000" } } });
		dispose();
	});
});

// --- a removal made in this browser still removes the key ----------------------

test("a reset, a deleted card and a cleared role in this browser are removed from the file", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const seed = seededFor("b.A");
		seed.overlay.thermalColors = { hot: "#ff0000" };
		const card = sdCard(seed);
		await store.loadFromMachine(card.conn);
		// Meanwhile another browser adds a card: it must not be mistaken for
		// something this browser removed.
		const theirs = structuredClone(seed);
		theirs.overlay.cards["c-other"] = { name: "Theirs", spec: "x" };
		card.put(theirs);

		store.resetSection("thermalColors");
		store.removeCustomCard(SEED_CARD);
		store.clearAxisRole("U");
		// Save's own first step, with the card gone from this browser.
		store.replaceAllScreenCards("machine", { position: { col: 0, row: 0, colSpan: 156, rowSpan: 103 } });
		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.equal(saved.thermalColors, undefined, "the reset section is gone");
		assert.equal(saved.cards[SEED_CARD], undefined, "the deleted card is gone");
		assert.equal(saved.screens.layouts.machine[SEED_CARD], undefined, "and so is its placement");
		assert.equal(saved.axisRoles, undefined, "the cleared role is gone");
		assert.deepEqual(saved.cards["c-other"], { name: "Theirs", spec: "x" }, "a key we never loaded is kept");
		dispose();
	});
});

test("a removal survives a page reload before Save", async () => {
	await inBrowser(async () => {
		const first = boot("A");
		const card = sdCard(seededFor("b.A"));
		await first.store.loadFromMachine(card.conn);
		first.store.removeCustomCard(SEED_CARD);
		first.store.clearAxisRole("U");
		first.dispose();

		// The reload: a new store, seeded from the same browser storage. It is
		// dirty, so its load stops at the guard and reads nothing in.
		const { store, dispose } = boot("A");
		assert.equal(store.dirty, true, "fixture: the unsaved removal survived the reload");
		await store.loadFromMachine(card.conn);
		await store.saveToMachine(card.conn);

		const saved = card.file().overlay;
		assert.equal(saved.cards, undefined, "the card deleted before the reload is removed from the file");
		assert.equal(saved.axisRoles, undefined);
		assert.equal(saved.macros.autoConfirmRun, true, "untouched keys stay");
		dispose();
	});
});

test("a second Save with no new edits changes nothing in the file", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ hot: "#ff0000" });
		store.setAxisRole("C", "Coupler");
		const card = sdCard(seededFor("b.A"));
		await store.loadFromMachine(card.conn);
		await store.saveToMachine(card.conn);
		const afterFirst = card.file();

		// Memory still lacks the keys it never loaded. A second save must not
		// read their absence as "removed since the last save".
		store.markLayoutDirty();
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file(), afterFirst);
		dispose();
	});
});

// --- test 5: one write route ----------------------------------------------------

/** Every non-comment source line under src/, with its file. */
function sourceLines(): Array<{ path: string; code: string }> {
	const root = fileURLToPath(new URL("../src", import.meta.url));
	const out: Array<{ path: string; code: string }> = [];
	const walk = (dir: string): void => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const path = `${dir}/${entry.name}`;
			if (entry.isDirectory()) { walk(path); continue; }
			if (!/\.tsx?$/.test(entry.name)) continue;
			for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
				const code = line.trim();
				if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) continue;
				out.push({ path: path.replaceAll("\\", "/"), code });
			}
		}
	};
	walk(root);
	return out;
}

const UPLOADS_CONFIG_FILE = /\.upload\(\s*(CONFIG_FILE|["'`]0:\/sys\/dwc-ng-config\.json["'`])/;
const CALLS_UPLOADER = /\buploadConfigDocument\(/;

test("the scan patterns match the lines they exist to find", () => {
	// Positive control: a scan that cannot match is green forever.
	assert.match("await connector.upload(CONFIG_FILE, payload);", UPLOADS_CONFIG_FILE);
	assert.match("await c.upload( \"0:/sys/dwc-ng-config.json\", text)", UPLOADS_CONFIG_FILE);
	assert.match("await uploadConfigDocument(connector, doc);", CALLS_UPLOADER);
	assert.doesNotMatch("await connector.upload(path, body);", UPLOADS_CONFIG_FILE);
});

test("the config file has exactly one upload call site, and it takes only a merged document", () => {
	const lines = sourceLines();
	const uploads = lines.filter(l => UPLOADS_CONFIG_FILE.test(l.code));
	assert.equal(uploads.length, 1, `expected one upload of CONFIG_FILE, found:\n${uploads.map(u => `${u.path}: ${u.code}`).join("\n")}`);
	assert.match(uploads[0]!.path, /\/config\/saveDocument\.ts$/, "and it is inside the sealed save module");

	const callers = lines.filter(l => CALLS_UPLOADER.test(l.code) && !/^export (async )?function/.test(l.code));
	assert.equal(callers.length, 1, `expected one caller of uploadConfigDocument, found:\n${callers.map(u => `${u.path}: ${u.code}`).join("\n")}`);
	assert.match(callers[0]!.path, /\/config\/store\.ts$/, "saveToMachine stays the only CONFIG_FILE writer");
});

// --- both transports, against the mock: the gesture that failed three times ----
//
// The fix sits above the connector (download, then upload), so it holds for any
// connector. These two run it through each REAL one against mock-duet, with the
// mock's own seeded file and the mock's own board id — a dirty browser pressing
// Save on a freshly seeded machine.

const MOCK_BOARD = "0JDAM-9F6NU-F05S0-7JKDJ-3SD6T-1SWQ1";

async function saveOverSeed(connector: Connector): Promise<Record<string, any>> {
	const seededBytes = await connector.download(CONFIG_FILE);
	const seeded = (JSON.parse(seededBytes) as CardFile).overlay;
	assert.equal(seeded.axisRoles.U, "Z motor 1", "fixture: the mock seeded its file");

	const { store, dispose } = boot(MOCK_BOARD);
	store.setThermalColors({ hot: "#ff0000" });
	store.setAxisRole("C", "Mine");
	await store.loadFromMachine(connector);
	assert.equal(store.config.axisRoles.U, undefined, "fixture: the seed is NOT in memory");
	await store.saveToMachine(connector);
	dispose();

	const saved = (JSON.parse(await connector.download(CONFIG_FILE)) as CardFile).overlay;
	// Everything the seed held and this browser did not edit, byte for byte.
	assert.deepEqual({ ...saved, thermalColors: undefined, axisRoles: { ...saved.axisRoles, C: seeded.axisRoles.C } }, { ...seeded, thermalColors: undefined });
	assert.equal(saved.thermalColors.hot, "#ff0000");
	assert.equal(saved.axisRoles.C, "Mine");
	return saved;
}

test("rr_ transport: Save on a freshly seeded mock keeps the seed", async () => {
	await inBrowser(async () => {
		const mock = createMockServer({ tickMs: 0 });
		const port = await mock.listen(0);
		const connector = new PollConnector({ baseUrl: `http://127.0.0.1:${port}`, autoPoll: false, retryDelayMs: 10 });
		try {
			await connector.connect();
			await saveOverSeed(connector);
		} finally {
			await connector.disconnect().catch(() => undefined);
			await mock.close();
		}
	});
});

test("DSF transport: Save on a freshly seeded mock keeps the seed", async () => {
	await inBrowser(async () => {
		const mock = createMockServer({ dsf: true, tickMs: 0 });
		const port = await mock.listen(0);
		const connector = new DsfConnector({ baseUrl: `http://127.0.0.1:${port}` });
		try {
			await connector.connect();
			await saveOverSeed(connector);
		} finally {
			await connector.disconnect().catch(() => undefined);
			await mock.close();
		}
	});
});

// --- the machine changes under a save -------------------------------------------

test("the machine changes while the card is being read: Save refuses and writes nothing", async () => {
	await inBrowser(async () => {
		let dispose = (): void => undefined;
		let switchTo = (_uniqueId: string): void => undefined;
		const store = createRoot(d => {
			dispose = d;
			const [ms, setMs] = createSignal<MachineStore | null>(openMachineStore({ kind: "board", uniqueId: "A" }));
			switchTo = uniqueId => void setMs(openMachineStore({ kind: "board", uniqueId }));
			return createConfigStore({ machineStore: ms });
		});
		store.setAxisRole("C", "A's coupler");
		const card = sdCard(seededFor("b.A"));
		const original = card.file();
		// Identity re-resolves to another board while the read-back is in flight.
		const read = card.conn.download.bind(card.conn);
		(card.conn as { download: Connector["download"] }).download = async path => {
			const text = await read(path);
			switchTo("B");
			return text;
		};

		await assert.rejects(store.saveToMachine(card.conn), /machine changed/);

		assert.equal(card.state.uploads.length, 0, "A's edits are not written under B's name");
		assert.deepEqual(card.file(), original);
		dispose();
	});
});

test("the same machine re-resolved during a save is not a change", async () => {
	await inBrowser(async () => {
		let dispose = (): void => undefined;
		let reopen = (): void => undefined;
		const store = createRoot(d => {
			dispose = d;
			const [ms, setMs] = createSignal<MachineStore | null>(openMachineStore({ kind: "board", uniqueId: "A" }));
			// A NEW handle object for the SAME board.
			reopen = () => void setMs(openMachineStore({ kind: "board", uniqueId: "A" }));
			return createConfigStore({ machineStore: ms });
		});
		store.setAxisRole("C", "Coupler");
		const card = sdCard(null);
		const read = card.conn.download.bind(card.conn);
		(card.conn as { download: Connector["download"] }).download = async path => {
			reopen();
			return read(path);
		};

		await store.saveToMachine(card.conn);

		assert.equal(card.state.uploads.length, 1);
		assert.equal(card.file().overlay.axisRoles.C, "Coupler");
		dispose();
	});
});

// --- review round: suspicions, each reproduced before any code changed ----------

const ROTATED = { col: 0, row: 0, colSpan: 156, rowSpan: 103, orientation: "vertical" as const };

// Finding 1. The reader of the file keeps four numbers of a placement and drops
// `orientation` (config/parse.ts asSlotRect). A decision that compares what
// this browser holds in memory against what the reader made of the file is
// then comparing two different shapes of the same value.

test("a rotated card saved in this session, then Reset everything: its placement leaves the file", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setScreenCard("machine", "position", ROTATED);
		await store.saveToMachine(card.conn);
		assert.deepEqual(card.file().overlay.screens.layouts.machine.position, ROTATED, "fixture: saved with its orientation");

		store.resetAll();
		await store.saveToMachine(card.conn);

		assert.equal(card.file().overlay.screens, undefined, "reset means gone from the card too");
		dispose();
	});
});

test("a rotated card taken off a custom screen, and then the screen deleted: nothing of either stays", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		const screen = store.addScreen("Mine");
		store.setScreenCard(screen, "position", ROTATED);
		store.setScreenCard(screen, "console", { col: 0, row: 200, colSpan: 156, rowSpan: 50 });
		await store.saveToMachine(card.conn);

		store.setScreenCard(screen, "position", null);
		await store.saveToMachine(card.conn);
		assert.deepEqual(Object.keys(card.file().overlay.screens.custom[screen].cards), ["console"], "the rotated placement is removed");

		store.setScreenCard(screen, "position", ROTATED);
		await store.saveToMachine(card.conn);
		store.removeScreen(screen);
		await store.saveToMachine(card.conn);
		assert.equal(card.file().overlay.screens, undefined, "no nameless stub of the deleted screen");
		dispose();
	});
});

test("a deleted custom card that was placed rotated leaves no orphan placement", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		const id = store.addCustomCard("Mine", "spec");
		store.setScreenCard("machine", id, ROTATED);
		await store.saveToMachine(card.conn);

		store.removeCustomCard(id);
		// Save's first step, with the card gone: the record no longer names it.
		store.replaceAllScreenCards("machine", {});
		await store.saveToMachine(card.conn);

		assert.equal(card.file().overlay.cards, undefined);
		assert.equal(card.file().overlay.screens, undefined, "its placement went with it");
		dispose();
	});
});

test("after a reload, a rotated card this browser did not move is not this browser's edit", async () => {
	await inBrowser(async () => {
		const first = boot("A");
		const card = sdCard(null);
		first.store.setScreenCard("machine", "position", ROTATED);
		await first.store.saveToMachine(card.conn);
		first.dispose();

		const { store, dispose } = boot("A");
		await store.loadFromMachine(card.conn);
		// Another browser moves the card and saves.
		const theirs = card.file();
		theirs.overlay.screens.layouts.machine.position = { ...ROTATED, row: 400 };
		card.put(theirs);

		// This browser changes a colour. Save's first step re-captures the
		// layout from the canvas, which still knows the card is rotated.
		store.setThermalColors({ hot: "#ff0000" });
		store.replaceAllScreenCards("machine", { position: ROTATED });
		await store.saveToMachine(card.conn);

		assert.deepEqual(card.file().overlay.screens.layouts.machine.position, { ...ROTATED, row: 400 }, "their move stands");
		dispose();
	});
});

// Finding 3.

test("an edit made while the upload is running is still unsaved afterwards", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setAxisRole("C", "Coupler");
		const upload = card.conn.upload.bind(card.conn);
		let editDuringUpload = (): void => store.setAxisRole("U", "typed during the upload");
		(card.conn as { upload: Connector["upload"] }).upload = async (path, body) => {
			editDuringUpload();
			editDuringUpload = () => undefined;
			return upload(path, body);
		};

		await store.saveToMachine(card.conn);

		assert.equal(card.file().overlay.axisRoles.U, undefined, "fixture: the late edit is not on the card");
		assert.equal(store.dirty, true, "so it is not saved, and must not be shown as saved");

		// Control: with nothing edited during the upload, the same save clears the flag.
		await store.saveToMachine(card.conn);
		assert.equal(store.dirty, false);
		assert.equal(card.file().overlay.axisRoles.U, "typed during the upload");
		dispose();
	});
});

test("a card dragged while the upload is running is still unsaved afterwards", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setAxisRole("C", "Coupler");
		const upload = card.conn.upload.bind(card.conn);
		(card.conn as { upload: Connector["upload"] }).upload = async (path, body) => {
			// A layout edit changes no overlay key: it only reports itself.
			store.markLayoutDirty();
			return upload(path, body);
		};

		await store.saveToMachine(card.conn);

		assert.equal(store.dirty, true);
		dispose();
	});
});

// Minor findings.

test("an upload that fails leaves no backup row and no 'Saved as'", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setAxisRole("C", "Coupler");
		(card.conn as { upload: Connector["upload"] }).upload = async () => { throw new Error("HTTP 503"); };

		await assert.rejects(store.saveToMachine(card.conn, "will not happen"), /503/);

		assert.equal(store.snapshots.length, 0, "no backup of a save that did not happen");
		assert.equal(store.lastSaved, null);
		assert.equal(store.dirty, true);
		dispose();
	});
});

test("the backup of a save is of what was saved, not of an edit made during the upload", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setThermalColors({ hot: "#ff0000" });
		const upload = card.conn.upload.bind(card.conn);
		(card.conn as { upload: Connector["upload"] }).upload = async (path, body) => {
			store.setThermalColors({ hot: "#00ff00" });
			return upload(path, body);
		};

		await store.saveToMachine(card.conn, "red");

		assert.equal(store.snapshots[0]!.label, "red");
		assert.equal(store.snapshots[0]!.overlay.thermalColors?.hot, "#ff0000");
		dispose();
	});
});

test("the damaged-file refusal says what to do about it", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		store.setThermalColors({ hot: "#ff0000" });
		const card = sdCard(null);
		card.state.text = "{ not json";

		await assert.rejects(
			store.saveToMachine(card.conn),
			(err: Error) => /not saved/.test(err.message) && err.message.includes(CONFIG_FILE) && /System/.test(err.message),
		);
		dispose();
	});
});

// --- final review round ---------------------------------------------------------

test("a machine edit kept back from another board's file stays unsaved, and after Clear the same Save button writes it", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		store.setAxisRole("C", "Coupler");
		const note = (): string | null => store.meta.saveNote;

		await store.saveToMachine(card.conn);
		assert.equal(card.file().overlay.axisRoles.C, undefined, "fixture: the machine edit is not on the card");
		assert.equal(store.dirty, true, "so it is not saved");
		assert.match(note() ?? "", /Adopt or Clear/, "and the store says why, for any Save card that mounts later");

		store.clearClaimedProfile();
		assert.equal(store.dirty, true, "Save is available with no further edit");
		assert.equal(note(), null, "the instruction has been followed");
		await store.saveToMachine(card.conn);

		assert.equal(card.file().machineId, "b.A");
		assert.deepEqual(card.file().overlay.axisRoles, { C: "Coupler" });
		assert.equal(store.dirty, false);
		dispose();
	});
});

test("a clean browser that presses Clear on another board's file has something to save", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		assert.equal(store.dirty, false, "fixture: clean");

		store.clearClaimedProfile();
		assert.equal(store.dirty, true);
		await store.saveToMachine(card.conn);

		assert.equal(card.file().machineId, "b.A");
		assert.equal(card.file().overlay.axisRoles, undefined, "the other board's machine half is replaced by this board's");
		assert.equal(store.dirty, false);
		dispose();
	});
});

test("Clear with nothing claimed changes nothing", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile("b.A"));
		await store.loadFromMachine(card.conn);
		store.clearClaimedProfile();
		assert.equal(store.dirty, false);
		dispose();
	});
});

test("only personal edits kept back nothing: that Save is clean, and the note is still in the store", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(otherBoardsFile());
		await store.loadFromMachine(card.conn);
		store.setThermalColors({ hot: "#ff0000" });
		const note = (): string | null => store.meta.saveNote;

		await store.saveToMachine(card.conn);

		assert.equal(store.dirty, false, "every edit this browser made is on the card");
		assert.match(note() ?? "", /another board/);
		dispose();
	});
});

test("a card dragged while the card is being read is still unsaved afterwards", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setAxisRole("C", "Coupler");
		const download = card.conn.download.bind(card.conn);
		(card.conn as { download: Connector["download"] }).download = async path => {
			// The layout was captured before the save began: this drag is not in it.
			store.markLayoutDirty();
			return download(path);
		};

		await store.saveToMachine(card.conn);

		assert.equal(store.dirty, true);
		dispose();
	});
});

test("a setting changed while the card is being read is in the save, and is saved", async () => {
	await inBrowser(async () => {
		const { store, dispose } = boot("A");
		const card = sdCard(null);
		store.setAxisRole("C", "Coupler");
		const download = card.conn.download.bind(card.conn);
		let once = (): void => store.setAxisRole("U", "typed during the read");
		(card.conn as { download: Connector["download"] }).download = async path => {
			once();
			once = () => undefined;
			return download(path);
		};

		await store.saveToMachine(card.conn);

		assert.equal(card.file().overlay.axisRoles.U, "typed during the read");
		assert.equal(store.dirty, false);
		dispose();
	});
});
