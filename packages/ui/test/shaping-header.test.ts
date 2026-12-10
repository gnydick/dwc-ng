/**
 * The Shaping screen's header RESET and ABORT, as CLICKS (#254).
 *
 * This workspace has no DOM harness, so a click is a call of the handler the
 * button's `onClick` is — `abortFromHeader` and `resetFromHeader`
 * (compose/shapingHeader.ts) — with the dependencies the header gives it. The
 * last section drives the REAL service through them, which is what "the button
 * is always live and the Capture card's Cancel is gone" comes to without a
 * renderer. A source scan of the JSX is kept at the end as a supplement only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRoot } from "solid-js";
import type { Connector } from "@dwc-ng/connector";
import { abortFromHeader, type HeaderDeps, type HeaderNote, headerNoteBad, headerNoteText, resetFromHeader } from "../src/compose/shapingHeader.ts";
import { shapingService } from "../src/compose/shapingService.ts";
import { motionBusy, type MotionState } from "../src/shaping/motionRun.ts";
import { stubShapingBase } from "./helpers/shaping.ts";
import { appStyles } from "./helpers/styles.ts";

const src = (rel: string): string => readFileSync(new URL(`../src/${rel}`, import.meta.url), "utf8");

const boards = (firmwareVersion: string | null) => ({ boards: firmwareVersion === null ? [] : [{ firmwareVersion }] });

/** A header with NO Lab behind it: the chunk is in whatever state `load` says. */
function bareHeader(firmwareVersion: string | null, load: () => Promise<unknown>, onSend?: (code: string) => string) {
	const sent: string[] = [];
	const notes: HeaderNote[] = [];
	let serviceAsked = 0;
	const deps: HeaderDeps = {
		load,
		service: () => { serviceAsked += 1; return null; },
		target: () => ({
			connector: { sendCode: async code => { sent.push(String(code)); return onSend?.(String(code)) ?? ""; } },
			om: boards(firmwareVersion) as never,
		}),
		note: note => { notes.push(note); },
	};
	return { deps, sent, notes, asked: () => serviceAsked };
}

const rejects = (): Promise<never> => Promise.reject(new TypeError("Failed to fetch dynamically imported module"));
const never = (): Promise<never> => new Promise<never>(() => undefined);

/* ------------------------------------------- the chunk cannot be loaded */

for (const [version, code] of [["3.7.1", "M25.1 S1"], ["3.6.3", "abort"]] as const) {
	test(`RRF ${version}: ABORT still sends ${code} when the Lab's chunk fails to load`, async () => {
		let loads = 0;
		const h = bareHeader(version, () => { loads += 1; return rejects(); });
		await abortFromHeader(h.deps);
		assert.deepEqual(h.sent, [code]);
		assert.equal(loads, 0, "ABORT does not wait on the chunk at all, so its failure cannot be in the way");
		assert.deepEqual(h.notes.map(n => n.kind === "abort" ? n.state.kind : n.kind), ["sending", "sent"]);
		assert.match(headerNoteText(h.notes.at(-1)!), new RegExp(`ABORT sent \\(${code.replace(".", "\\.")}\\)`));
		assert.equal(headerNoteBad(h.notes.at(-1)!), false);
	});
}

test("ABORT sends at once when the chunk is still loading and never finishes", async () => {
	const h = bareHeader("3.7.1", never);
	await abortFromHeader(h.deps);
	assert.deepEqual(h.sent, ["M25.1 S1"]);
});

test("ABORT without the Lab never rejects: a refused send is a note, not an unhandled rejection", async () => {
	const h = bareHeader("3.7.1", rejects, () => { throw new Error("HTTP 503"); });
	await abortFromHeader(h.deps);
	const last = h.notes.at(-1)!;
	assert.equal(headerNoteBad(last), true);
	assert.match(headerNoteText(last), /DID NOT REACH THE MACHINE\..*M25\.1 S1: HTTP 503/);
});

test("ABORT without the Lab on an unknown firmware line sends nothing and says so", async () => {
	const h = bareHeader("3.5.4", rejects);
	await abortFromHeader(h.deps);
	assert.deepEqual(h.sent, []);
	assert.equal(headerNoteBad(h.notes.at(-1)!), true);
	assert.match(headerNoteText(h.notes.at(-1)!), /SENT NOTHING\..*3\.5\.4/);
});

test("ABORT still sends when the chunk landed but the service cannot be built", async () => {
	const h = bareHeader("3.7.1", rejects);
	let asked = 0;
	await abortFromHeader({ ...h.deps, service: () => { asked += 1; throw new Error("the factory threw"); } });
	assert.equal(asked, 1, "the fixture must have gone down the service arm first");
	assert.deepEqual(h.sent, ["M25.1 S1"]);
});

test("RESET loads the chunk when it has not landed, and resets once it has", async () => {
	const h = bareHeader("3.7.1", rejects);
	let landed = false;
	let resets = 0;
	await resetFromHeader({
		...h.deps,
		load: async () => { landed = true; },
		service: () => (landed ? { abort: async () => undefined, reset: () => { resets += 1; } } : null),
	});
	assert.equal(resets, 1);
	assert.deepEqual(h.notes, [{ kind: "none" }]);
	assert.deepEqual(h.sent, []);
});

test("RESET says so when the chunk cannot be loaded, sends nothing, and does not reject", async () => {
	const h = bareHeader("3.7.1", rejects);
	await resetFromHeader(h.deps);
	assert.deepEqual(h.sent, []);
	assert.equal(h.notes.length, 1);
	assert.equal(h.notes[0]!.kind, "reset-failed");
	assert.equal(headerNoteBad(h.notes[0]!), true);
	assert.match(headerNoteText(h.notes[0]!), /RESET did nothing.*Failed to fetch dynamically imported module/);
});

test("red check: a handler that awaited the chunk first would send nothing on a rejected import", async () => {
	// The shape the header had before: `load().then(() => service.abort())`.
	const h = bareHeader("3.7.1", rejects);
	const old = h.deps.load().then(() => h.deps.service()!.abort());
	await assert.rejects(old);
	assert.deepEqual(h.sent, [], "which is why the assertions above can fail");
});

/* --------------------------------------------------- with the real service */

const RUNNING: MotionState = { kind: "running", run: "measure", step: 3, steps: 8, label: "X+ pass 1", captured: 1, expected: 4 };
const EVERY_STATE: readonly MotionState[] = [
	{ kind: "idle" },
	{ kind: "planning", run: "measure" },
	RUNNING,
	{ kind: "restoring", run: "measure", captured: 4, expected: 4 },
	{ kind: "fitting", run: "measure", done: 3, total: 4 },
	{ kind: "ended", run: "measure", outcome: { kind: "failed", why: "no capture appeared" }, captured: 2, expected: 4, touched: true, shaper: "left-off" },
];

/** A header over the REAL service, as compose/cards.tsx wires it once the chunk has landed. */
function liveHeader(firmwareVersion: string) {
	const base = stubShapingBase();
	const sent: string[] = [];
	const connector = { sendCode: async (code: string): Promise<string> => { sent.push(String(code)); return ""; } } as unknown as Connector;
	const om = { om: boards(firmwareVersion) } as unknown as typeof base.om;
	const svc = shapingService({ ...base, connector, om });
	const notes: HeaderNote[] = [];
	const deps: HeaderDeps = {
		load: () => Promise.resolve(),
		service: () => svc,
		target: () => ({ connector, om: om.om }),
		note: note => { notes.push(note); },
	};
	return { svc, deps, sent, notes };
}

for (const state of EVERY_STATE) {
	test(`clicking ABORT while the screen is ${state.kind} acts: one stop code, and the slot is free`, async () => {
		await createRoot(async dispose => {
			const h = liveHeader("3.7.1");
			if (state.kind !== "idle") h.svc.beginMotion()!.report(state);
			await abortFromHeader(h.deps);
			assert.deepEqual(h.sent, ["M25.1 S1"], "there is no state the click is refused in");
			assert.equal(motionBusy(h.svc.motion()), false);
			assert.equal(h.svc.abortState().kind, "sent");
			assert.deepEqual(h.notes, [{ kind: "none" }], "with the Lab loaded, the Lab's own cards say what happened");
			dispose();
		});
	});

	test(`clicking RESET while the screen is ${state.kind} acts: nothing is sent, and the next run can start`, async () => {
		await createRoot(async dispose => {
			const h = liveHeader("3.7.1");
			if (state.kind !== "idle") h.svc.beginMotion()!.report(state);
			await resetFromHeader(h.deps);
			assert.deepEqual(h.sent, []);
			assert.equal(motionBusy(h.svc.motion()), false);
			assert.notEqual(h.svc.beginMotion(), null);
			dispose();
		});
	});
}

test("the service offers no cancel: ABORT and RESET are the only ways it ends a run", () => {
	createRoot(dispose => {
		const { svc } = liveHeader("3.7.1");
		const enders = Object.keys(svc).filter(k => /cancel|abort|reset|stop/i.test(k)).sort();
		assert.deepEqual(enders, ["abort", "abortState", "reset"], "the Capture card's Cancel called `cancelMotion`, which is gone");
		dispose();
	});
});

/* ------------------------------------------------- supplement: the source */

test("supplement (source scan): the header's two buttons are wired to the handlers and carry no `disabled`", () => {
	const cards = src("compose/cards.tsx");
	const from = cards.indexOf("function ShapingHeaderActions(");
	const to = cards.indexOf("export interface CardRender", from);
	assert.ok(from > 0 && to > from, "the header component must be found, or every check below passes on nothing");
	const header = cards.slice(from, to);
	const buttons: string[] = [...(header.match(/<button[\s\S]*?<\/button>/g) ?? [])];
	const reset = buttons.find(b => />\s*RESET\s*</.test(b));
	const abort = buttons.find(b => />\s*ABORT\s*</.test(b));
	assert.ok(reset !== undefined && abort !== undefined);
	for (const button of [reset, abort]) assert.doesNotMatch(button, /disabled/);
	assert.match(reset, /resetFromHeader\(deps\)/);
	assert.match(abort, /abortFromHeader\(deps\)/);
	assert.equal(Math.abs(buttons.indexOf(reset) - buttons.indexOf(abort)), 1, "adjacent");
	assert.match(cards, /"shaping-status": \{[\s\S]*?actions: ctx => <ShapingHeaderActions ctx=\{ctx\} \/>/);
	// The Capture card renders no cancel control of its own.
	const lab = src("cards/ShapingCards.tsx");
	assert.doesNotMatch(lab, /cancelMotion|shp-run-stop/);
	assert.doesNotMatch(appStyles(), /shp-run-stop/);
});

test("the header's handlers are reachable without the Lab's chunk: the module imports nothing from it", () => {
	const header = src("compose/shapingHeader.ts");
	const imports = [...header.matchAll(/^import .* from "(.*)";$/gm)].map(m => m[1]);
	assert.deepEqual(imports, ["../control/machineAbort.ts"]);
});
