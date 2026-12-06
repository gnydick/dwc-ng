/**
 * The sealed route by which the config file on the machine's SD card is
 * written: read what is there, apply this browser's edits to it, upload the
 * result. Three steps, each taking only the previous step's output:
 *
 *     readBackConfigFile(connector)        → ReadBack
 *     mintConfigDocument(ReadBack, edits)  → ConfigDocument
 *     uploadConfigDocument(connector, ConfigDocument)
 *
 * @invariant save-applies-edits-to-the-file-read-back
 * @rung 7  sole-constructor types — `uploadConfigDocument` accepts only a
 *          `ConfigDocument`; the one producer of a ConfigDocument is
 *          `mintConfigDocument`, which accepts only a `ReadBack`; the one
 *          producer of a ReadBack is `readBackConfigFile`, which downloads the
 *          file. Both are classes with a private field whose constructors
 *          never leave this module, so a hand-built object is a compile error
 *          (test/config-save-document-type.test.ts) and "upload the overlay I
 *          have in memory" has no expression through this route. The document
 *          is built from the file AS WRITTEN plus edits, not from what this
 *          build parsed out of it, so a key this build does not know is not
 *          something the mint has a way to drop. SCOPE: this is a claim about
 *          what this route can upload. That this route is the only one is a
 *          separate, weaker invariant — see config-file-has-one-upload-site on
 *          `uploadConfigDocument` below
 * @why the save used to upload this browser's overlay as the whole file. The
 *      overlay is routinely a SUBSET of the file by design — loadFromMachine
 *      withholds the person half from a browser with unsaved edits, and the
 *      machine half of a file stamped for another machine — so every key that
 *      was not loaded was destroyed, silently (#198: three measured wipes, each
 *      one reported as a card that would not render). The same holds across
 *      VERSIONS: an older build must not wipe what a newer one wrote
 * @note which objects are ONE value (`ONE_VALUE` below) is a hand-kept list.
 *       A record missing from it is merged field by field, which can mix two
 *       browsers' edits inside it. Nothing checks the list against the types.
 */
import { FileNotFoundError, isPlainObject, safeEntries, type Connector } from "@dwc-ng/connector";
import { applyEdits } from "../util/jsonMerge.ts";
import type { IdentifiedMachine } from "./machineId.ts";
import { stampMachineOverlay } from "./migrateStorage.ts";
import { parseOverlay, readOverlayPayload, type OverlayPayload } from "./parse.ts";
import {
	CONFIG_FILE, CONFIG_VERSION, isCustomCardId, joinOverlay, splitOverlay,
	type ConfigOverlay, type DeepPartial, type MachineConfig, type PersonConfig,
} from "./types.ts";

/** Why a save wrote nothing. The message is for the operator, as it stands. */
export class ConfigSaveRefused extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ConfigSaveRefused";
	}
}

class ReadBack {
	/** `null` — there is no file, so there is nothing on the card to keep. */
	readonly #file: OverlayPayload | null;
	constructor(file: OverlayPayload | null) { this.#file = file; }
	get file(): OverlayPayload | null { return this.#file; }
}

class ConfigDocument {
	readonly #text: string;
	constructor(text: string) { this.#text = text; }
	/** The exact bytes that go to the card. */
	get text(): string { return this.#text; }
}

// Types only: the constructors stay inside this module.
export type { ConfigDocument, ReadBack };

/**
 * Read the file a save is about to replace. ONE request.
 *
 * Refuses — writes nothing, by never producing the value an upload needs —
 * when the card cannot be read, or holds a file this build cannot understand
 * (damaged, or a different config VERSION): in both cases there may be
 * settings there that a write would destroy unseen. Gabe, 2026-12-05:
 * "Refuse and say so".
 *
 * A newer build that only ADDS fields under the same version is not this
 * case: it reads fine, and its extra fields ride through the mint untouched.
 * A different version number says the known keys themselves may mean
 * something else (config/types.ts CONFIG_VERSION), and there is no safe way
 * to apply an edit to a key whose meaning is unknown.
 *
 * No file at all is not a failure: it is a card with nothing to keep. A file
 * of zero length is the same fact.
 */
export async function readBackConfigFile(connector: Connector): Promise<ReadBack> {
	let text: string;
	try {
		text = await connector.download(CONFIG_FILE);
	} catch (err) {
		if (err instanceof FileNotFoundError) return new ReadBack(null);
		throw new ConfigSaveRefused("Could not read the saved layout from the printer — not saved, try again.");
	}
	if (text.trim() === "") return new ReadBack(null);
	const file = readOverlayPayload(text);
	if (file === null) {
		throw new ConfigSaveRefused(
			"The saved layout on the printer cannot be read (damaged, or from a newer version) — not saved. "
			+ `Fix or delete ${CONFIG_FILE} in System files, then save again.`,
		);
	}
	return new ReadBack(file);
}

/** This browser's side of a save. */
export interface SaveEdits {
	/** The overlay as it is in memory now. */
	readonly local: ConfigOverlay;
	/**
	 * Each half as it was when this browser last took it from, or wrote it to,
	 * a config file. `local` minus `base` is what this browser CHANGED; a key
	 * in neither is one it never held.
	 */
	readonly base: { readonly machine: DeepPartial<MachineConfig>; readonly person: DeepPartial<PersonConfig> };
	/** The connected machine: the stamp the document is written under. */
	readonly machine: IdentifiedMachine;
}

/**
 * Objects in the overlay that are ONE value: replaced whole, never mixed
 * field by field ("last save wins, whole card" — Gabe, 2026-12-06). `*` is
 * any one key.
 *
 *  - a card's placement on a built-in or a custom screen (its whole slot
 *    record: position, size, orientation);
 *  - a custom card's definition: a name over half of someone else's spec is a
 *    card nobody wrote, and a deleted card must leave nothing behind;
 *  - a tool's dock sensor: a pin number with another edit's polarity is a
 *    sensor nobody chose;
 *  - the motion envelope, which is declared whole by its own type.
 */
const ONE_VALUE: readonly (readonly string[])[] = [
	["screens", "layouts", "*", "*"],
	["screens", "custom", "*", "cards", "*"],
	["cards", "*"],
	["dockSensors", "*"],
	["shaping", "envelope"],
];
const isOneValue = (path: readonly string[]): boolean =>
	ONE_VALUE.some(pattern => pattern.length === path.length && pattern.every((part, i) => part === "*" || part === path[i]));

/**
 * The document a save writes: the file as read back, with this browser's
 * edits applied (util/jsonMerge.ts `applyEdits`).
 *
 * The edits are applied to the file AS WRITTEN, and compared against the file
 * as this build understands it. So a key this build does not know — a whole
 * section, a field inside a known one, a field beside `version` — is carried
 * through as it is, and a known key this browser removed is still removed.
 *
 * Every DECISION is made between three values that came out of the same
 * reader (`parseOverlay`): the base, this browser's overlay, and the file.
 * The base and the overlay are this browser's own data, but they are not in
 * the reader's shape — the overlay in memory can hold what the reader drops
 * (a placement's `orientation`, config/parse.ts `asSlotRect`), and a base
 * taken in this session is a copy of it while one restored after a reload
 * has been through the reader. Comparing across that difference turned a
 * removal into "they changed it" and an untouched card into "our edit".
 * What is WRITTEN is still the overlay as it is, and the file as it is.
 *
 * It does not ask who the file was written for: settings files are portable
 * (Gabe, 2026-12-06), so a file stamped for another machine is merged into
 * like any other. The result is stamped with the machine that wrote it.
 *
 * No file: nothing to keep; the document is `local`.
 */
export function mintConfigDocument(readBack: ReadBack, edits: SaveEdits): ConfigDocument {
	const { machineId } = stampMachineOverlay(splitOverlay(edits.local).machine, edits.machine);
	const seal = (overlay: Record<string, unknown>, beside: Record<string, unknown>): ConfigDocument =>
		// Ours last: nothing found beside them in the file can stand in for
		// the version, the stamp or the overlay.
		new ConfigDocument(JSON.stringify({ ...beside, version: CONFIG_VERSION, machineId, overlay }, null, "\t"));
	const file = readBack.file;
	if (file === null) return seal(edits.local, {});

	const merged = applyEdits(parseOverlay(joinOverlay(edits.base.machine, edits.base.person)), edits.local, file.raw, {
		oursUnderstood: parseOverlay(edits.local),
		understood: file.known,
		oneValue: isOneValue,
	});
	const beside: Record<string, unknown> = {};
	for (const [key, value] of safeEntries(file.envelope)) beside[key] = value;
	return seal(keepPlacementsOfUnseenCards(merged, edits.local, file.raw), beside);
}

/**
 * The ONE upload of CONFIG_FILE. Takes a minted document and nothing else.
 *
 * @invariant config-file-has-one-upload-site
 * @rung 6  choke-point — this function is the sole route by which
 *          CONFIG_FILE is uploaded, and saveToMachine is its sole caller. Not
 *          rung 7: nothing in the types holds it — `Connector.upload` takes
 *          any path, so a second call site elsewhere compiles. What notices
 *          one is a source scan (test/config-save-merge.test.ts): it fails
 *          unless exactly one line uploads CONFIG_FILE, by the constant or by
 *          its literal path, that line is this one, and this function has
 *          exactly one caller
 * @why every guarantee the sealed route above gives — merged with the file,
 *      stamped, no label — is a guarantee about THIS route. A second writer
 *      has none of them, and is the wholesale overwrite again
 * @debt promote by giving the connector a config-file write that takes a
 *       ConfigDocument, and making CONFIG_FILE unacceptable to the general
 *       `upload`, so a second call site is a compile error.
 */
export async function uploadConfigDocument(connector: Connector, document: ConfigDocument): Promise<void> {
	await connector.upload(CONFIG_FILE, document.text);
}

/**
 * A browser cannot remove the placement of a card it cannot see.
 *
 * A custom card's slot survives a screen's composition only while the card's
 * definition is known (compose/screens.ts `screenList`), and Save rebuilds
 * each screen's placement record from that composition
 * (`captureScreenGeometry`). So a browser that holds a placement but was never
 * given the definition — the person half withheld by the dirty guard — drops
 * the placement from its own overlay on Save, and the merge would read that
 * as "removed here". It was not a gesture: there was no card on screen to
 * remove.
 *
 * The test is on the DEFINITION: kept in the merged document, absent from
 * this browser. A card this browser deleted has no definition in the merged
 * document, so its placements go with it; a card this browser can see had its
 * placement removed by someone who could see it.
 */
function keepPlacementsOfUnseenCards(merged: Record<string, unknown>, local: ConfigOverlay, theirs: Record<string, unknown>): Record<string, unknown> {
	// Walked as plain records: only key presence matters here, and what is
	// restored is restored as written.
	type Loose = Record<string, unknown>;
	const record = (value: unknown): Loose => (isPlainObject(value) ? value : {});
	const out = structuredClone(merged);
	const mergedCards = record(out.cards);
	const unseen = (cardId: string): boolean =>
		isCustomCardId(cardId)
		&& Object.hasOwn(mergedCards, cardId)
		&& local.cards?.[cardId] === undefined;
	const restore = (target: Loose, from: Loose): void => {
		for (const [cardId, value] of safeEntries(from)) {
			if (unseen(cardId) && !Object.hasOwn(target, cardId)) target[cardId] = structuredClone(value);
		}
	};
	const theirScreens = record(theirs.screens);
	// Built-in screens: the record is an override, so one this browser dropped
	// whole is rebuilt to carry the unseen card's placement.
	for (const [screenId, cards] of safeEntries(record(theirScreens.layouts))) {
		if (!safeEntries(record(cards)).some(([cardId]) => unseen(cardId))) continue;
		const screens = (out.screens = record(out.screens));
		const layouts = (screens.layouts = record(screens.layouts));
		restore((layouts[screenId] = record(layouts[screenId])), record(cards));
	}
	// Custom screens: the record IS the screen. One that is gone from the
	// merged document was deleted, and its placements have nowhere to go.
	for (const [screenId, screen] of safeEntries(record(theirScreens.custom))) {
		const kept = record(record(out.screens).custom)[screenId];
		if (!isPlainObject(kept) || !isPlainObject(screen)) continue;
		restore((kept.cards = record(kept.cards)), record(screen.cards));
	}
	return out;
}
