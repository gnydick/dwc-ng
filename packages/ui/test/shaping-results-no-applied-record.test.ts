/**
 * #286: a tool's results file holds no record of what is applied.
 *
 * Gabe, 2026-12-10, asked "What should I do with the `applied` field? Remove
 * it, or keep it": "remove it, the machine is the source."
 *
 * What is running is the board's `move.shaping`. What is saved is the tool's
 * `tpost<N>.g`. The results file is the session's measurements, and says
 * nothing about either. Three things follow, and each is pinned here:
 *   1. the record is not a field of `ToolResults`, and no store method reads
 *      or writes one;
 *   2. a file an older build wrote still has the field. It is read without
 *      error, the field is ignored, and the next save writes the file
 *      without it;
 *   3. Send and SAVE change the machine or the tpost file, and write nothing
 *      to the results file.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import { type Connector, FileNotFoundError } from "@dwc-ng/connector";

import { createShapingStore } from "../src/shaping/store.ts";
import { emptyResults, RESULTS_PATH } from "../src/shaping/results.ts";
import { parseResults, serializeResults } from "../src/shaping/resultsCodec.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { toolMacroPath } from "../src/shaping/toolMacro.ts";
import { hz } from "../src/shaping/engine/units.ts";
import type { ShaperSpec } from "../src/shaping/engine/shapers.ts";
import { stubShapingBase } from "./helpers/shaping.ts";

const SPEC: ShaperSpec = { type: "zvd", F: hz(40), S: 0.1 };

/** A results file as a build before this change wrote it: version 3, every
 *  key, and the `applied` record. Text, not an object run through today's
 *  writer, because today's writer cannot produce it. */
const oldFile = (applied: string): string =>
	`{"version":3,"tool":0,"measurement":null,"sweep":null,"candidates":[],"verified":[],"applied":${applied}}`;
const OLD_WITH_SHAPER = oldFile('{"type":"zvd","F":40,"S":0.1}');

function card() {
	const files = new Map<string, string>();
	const uploads: string[] = [];
	const sent: string[] = [];
	const connector = {
		sendCode: async (code: string): Promise<string> => { sent.push(code); return ""; },
		mkdir: async (): Promise<void> => undefined,
		download: async (path: string): Promise<string> => {
			const text = files.get(path);
			if (text === undefined) throw new FileNotFoundError(path);
			return text;
		},
		upload: async (path: string, content: Uint8Array | string): Promise<void> => {
			uploads.push(path);
			files.set(path, typeof content === "string" ? content : new TextDecoder().decode(content));
		},
	} as unknown as Connector;
	return { files, uploads, sent, connector };
}

/* ------------------------------------------------------------- 1. the type */

test("a tool's results hold no applied record", () => {
	assert.equal("applied" in emptyResults(0), false);
	assert.deepEqual(Object.keys(emptyResults(0)).sort(), ["candidates", "measurement", "sweep", "tool", "verified"]);
});

test("the store offers no reading and no writer of one", () => {
	const store = createShapingStore(card().connector) as unknown as Record<string, unknown>;
	for (const gone of ["applied", "setApplied", "saveApplied"]) assert.equal(gone in store, false, gone);
	assert.equal("setCandidates" in store, true, "the control: the same check sees a method that is there");
});

/* ------------------------------------------------------------- 2. old files */

test("a file an older build wrote, with an applied shaper in it, is read and the field is ignored", () => {
	const parsed = parseResults(OLD_WITH_SHAPER);
	assert.deepEqual(parsed, emptyResults(0));
	assert.equal("applied" in parsed!, false);
});

test("whatever the old field holds, the file still reads: it is not looked at", () => {
	for (const value of ["null", "7", '"zvd"', '{"type":"ei9"}', "[]"]) {
		assert.deepEqual(parseResults(oldFile(value)), emptyResults(0), value);
	}
});

test("red check: the same parser still refuses an old file whose OTHER fields are wrong", () => {
	assert.equal(parseResults(OLD_WITH_SHAPER.replace('"candidates":[]', '"candidates":7')), null);
	assert.equal(parseResults(OLD_WITH_SHAPER.replace('"version":3', '"version":2')), null);
});

test("what is written has no applied key, and reads back", () => {
	const text = serializeResults(emptyResults(0));
	assert.equal("applied" in (JSON.parse(text) as object), false);
	assert.deepEqual(parseResults(text), emptyResults(0));
});

test("a save over an old file writes it without the field, and keeps the rest", async () => {
	const c = card();
	c.files.set(RESULTS_PATH(0), OLD_WITH_SHAPER);
	const store = createShapingStore(c.connector);
	await store.load(0);
	assert.equal(store.error(), "", "the old file is not a file this build cannot read");
	store.setCandidates(0, []);
	await store.save(0);
	const written = JSON.parse(c.files.get(RESULTS_PATH(0))!) as Record<string, unknown>;
	assert.equal("applied" in written, false);
	assert.deepEqual(Object.keys(written).sort(), ["candidates", "measurement", "sweep", "tool", "verified", "version"]);
});

/* ------------------------------------------------------ 3. Send and SAVE */

for (const how of ["send", "macro"] as const) {
	test(`${how}: the apply writes nothing to the results file, and leaves unsaved work unsaved`, async () => {
		await createRoot(async dispose => {
			const c = card();
			const svc = shapingService({ ...stubShapingBase(), connector: c.connector });
			await svc.store.load(0);
			svc.store.setCandidates(0, []);
			assert.equal(svc.store.unsaved(0), true, "the fixture: there is unsaved work an apply could have swept up");

			await svc.applyShaper(0, SPEC, how);

			assert.equal(svc.applyState().kind, "done");
			// The control: the apply did reach the machine, or the tpost file.
			if (how === "send") assert.equal(c.sent.some(code => code.startsWith("M593")), true);
			else assert.equal(c.uploads.includes(toolMacroPath(0)), true);
			assert.equal(c.uploads.includes(RESULTS_PATH(0)), false, "the results file is not written");
			assert.equal(svc.store.unsaved(0), true);
			dispose();
		});
	});
}

/* ------------------------------------------------------------------ the card */

test("the status card's RUNNING line takes the board and nothing from the store", () => {
	const cards = readFileSync(new URL("../src/cards/ShapingCards.tsx", import.meta.url), "utf8");
	assert.match(cards, /const running = \(\): Applied => appliedTo\(svc\.tool\(\), props\.ctx\.om\.om\.state\.currentTool, shaping\(\)\);/);
	assert.doesNotMatch(cards, /shapingOffText|shapingIsOff/, "the shaping-off warning is gone (Gabe, 2026-12-10)");
	assert.doesNotMatch(cards, /svc\.applied\(/, "the service does not offer the record to the card");
});
