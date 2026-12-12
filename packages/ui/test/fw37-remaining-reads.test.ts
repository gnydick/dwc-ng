// GIT_246 — the object-model fields RRF 3.7 moved behind a flag, removed or
// made obsolete, checked against what dwc-ng reads, at both pinned firmware
// lines and through both transports.
//
// WHAT THIS PROVES. Each reader named below is fed by a real connector talking
// to an in-process mock-duet serving a real capture of the machine at that
// firmware line. The expected values are read from the capture file, never
// from the code under test.
//
// WHAT IT CANNOT PROVE. The mock's DSF surface serves the whole stored model
// to every subscriber. A read-only probe of the real DSF 3.7.1 printer
// (2026-12-08, evidence on issue #247) found the first socket frame carries
// these fields with or without verbose/obsolete; whether later DSF patches keep
// an obsolete field current is not modelled here (docs/mock-parity.md, #250).
// The DSF half of the "after live data" check is a no-op: the DSF connector
// has no poll, so only the rr half exercises a live patch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMockServer, type MockServer } from "../../mock-duet/src/server.ts";
import { loadCaptureFile } from "../../mock-duet/src/capture.ts";
import type { FirmwareVersion } from "../../mock-duet/src/firmware.ts";
import { DsfConnector, PollConnector } from "@dwc-ng/connector/testing";
import { createOmStore, type OmStore } from "../src/om/store.ts";
import { resolveMachineId } from "../src/config/machineId.ts";
import { firmwareLineOf } from "../src/om/firmware.ts";
import { isManualFan } from "../src/om/fans.ts";
import { jobFileOf } from "../src/om/job.ts";
import { travelAcceleration } from "../src/shaping/preconditions.ts";

interface Line {
	readonly firmware: FirmwareVersion;
	readonly line: "3.6" | "3.7";
	readonly capture: URL;
}

const LINES: readonly Line[] = [
	{ firmware: "3.6.3", line: "3.6", capture: new URL("../../mock-duet/captures/om-snapshot-2026-07-12.json", import.meta.url) },
	{ firmware: "3.7.1", line: "3.7", capture: new URL("../../mock-duet/captures/om-snapshot-3.7.1-2026-12-08.json", import.meta.url) },
];

const TRANSPORTS = ["rr", "dsf"] as const;
type Transport = (typeof TRANSPORTS)[number];

/** The capture as it is on disk: the independent source of every expectation. */
const rawCapture = (line: Line): any => JSON.parse(readFileSync(line.capture, "utf8"));

interface Session {
	readonly mock: MockServer;
	readonly base: string;
	readonly store: OmStore;
	/** One more round of live data: an rr poll; nothing to do on DSF, which pushes. */
	poll(): Promise<void>;
	close(): Promise<void>;
}

async function connect(line: Line, transport: Transport): Promise<Session> {
	const mock = createMockServer({
		tickMs: 0, firmware: line.firmware, model: loadCaptureFile(line.capture), dsf: transport === "dsf",
	});
	const port = await mock.listen(0);
	const base = `http://127.0.0.1:${port}`;
	const store = createOmStore({ machineStore: () => null });
	switch (transport) {
		case "rr": {
			const connector = new PollConnector({
				baseUrl: base, autoPoll: false, retryDelayMs: 10, maxRetries: 3, requestTimeoutMs: 2000, events: store.events,
			});
			await connector.connect();
			return {
				mock, base, store,
				poll: () => connector.pollOnce(),
				async close() {
					await connector.disconnect().catch(() => undefined);
					await mock.close();
				},
			};
		}
		case "dsf": {
			const connector = new DsfConnector({ baseUrl: base, requestTimeoutMs: 2000, events: store.events });
			await connector.connect();
			return {
				mock, base, store,
				poll: async () => undefined,
				async close() {
					await connector.disconnect().catch(() => undefined);
					await mock.close().catch(() => undefined);
				},
			};
		}
		default: {
			const unhandled: never = transport;
			throw new Error(`unhandled transport: ${String(unhandled)}`);
		}
	}
}

for (const line of LINES) {
	for (const transport of TRANSPORTS) {
		const where = `${line.firmware} over ${transport}`;

		test(`${where}: the machine is identified by the main board's uniqueId, before and (over rr) after live data`, async () => {
			const expected: unknown = rawCapture(line).boards[0].uniqueId;
			assert.equal(typeof expected, "string", "the capture carries a uniqueId to expect");
			const s = await connect(line, transport);
			try {
				assert.equal(firmwareLineOf(s.store.om), line.line);
				assert.deepEqual(resolveMachineId(s.store.om), { kind: "board", uniqueId: expected });
				// A live patch carries boards[] without uniqueId; it must not cost the
				// identity. Over rr only: DSF has no poll, so there it would prove nothing.
				if (transport === "rr") {
					await s.poll();
					assert.deepEqual(resolveMachineId(s.store.om), { kind: "board", uniqueId: expected });
				}
			} finally {
				await s.close();
			}
		});

		test(`${where}: the firmware card's file name, the travel acceleration and the fan split are all read`, async () => {
			const raw = rawCapture(line);
			const s = await connect(line, transport);
			try {
				await s.poll();
				const om = s.store.om;
				assert.equal(om.boards[0]!.firmwareFileName, raw.boards[0].firmwareFileName);
				// Each line's own home (GIT_250). The 3.7.1 capture holds 6000 in
				// both, so this alone cannot tell them apart; the M204 test below
				// and test/travel-acceleration.test.ts do.
				const expectedAccel: unknown = line.line === "3.7"
					? raw.move.motionSystems[0].travelAcceleration
					: raw.move.travelAcceleration;
				assert.equal(typeof expectedAccel, "number", "the capture carries a travel acceleration to expect");
				assert.equal(travelAcceleration(om), expectedAccel);
				// Thermostatic = driven by a sensor. The capture's own `sensors` lists
				// say which fans those are; `heaters` (gone in 3.7) plays no part.
				const manual = om.fans.map(f => isManualFan(f));
				const expected = (raw.fans as any[]).map(f => f !== null && f.thermostatic.sensors.length === 0);
				assert.deepEqual(manual, expected);
				assert.ok(expected.includes(true) && expected.includes(false), "the capture has fans of both kinds");
				// No job on either capture: job.file is an object naming no file.
				assert.equal(jobFileOf(om.job), null);
			} finally {
				await s.close();
			}
		});

		test(`${where}: an M204 T reaches the shaping reader through the connector`, async () => {
			const s = await connect(line, transport);
			try {
				await s.poll();
				assert.notEqual(travelAcceleration(s.store.om), 4321, "positive control: not already the value sent");
				s.mock.machine.execute("M204 T4321");
				// rr: the poll sees seqs.move move and refetches. DSF pushes on its
				// own timer, so wait for the patch to land.
				await s.poll();
				for (let i = 0; i < 100 && travelAcceleration(s.store.om) !== 4321; i++) {
					await new Promise((r) => setTimeout(r, 20));
				}
				assert.equal(travelAcceleration(s.store.om), 4321);
			} finally {
				await s.close();
			}
		});
	}
}

// --- positive controls: the mock can show the failure these tests rule out ---

test("3.7.1 over rr: without the v flag the mock hides boards[0].uniqueId, so the identity test can fail", async () => {
	const line = LINES[1]!;
	const s = await connect(line, "rr");
	try {
		const key = (await (await fetch(`${s.base}/rr_connect?password=&sessionKey=yes`)).json() as { sessionKey: number }).sessionKey;
		const ask = async (flags: string): Promise<any> =>
			(await (await fetch(`${s.base}/rr_model?key=boards&flags=${flags}`, { headers: { "X-Session-Key": String(key) } })).json() as { result: any }).result;
		assert.ok(!("uniqueId" in (await ask("d99n"))[0]), "hidden without v");
		assert.equal((await ask("d99vn"))[0].uniqueId, rawCapture(line).boards[0].uniqueId, "shown with v");
		// Without it, identity falls to the MAC: a different storage key for the same machine.
		const plain = await ask("d99n");
		const fallen = resolveMachineId({ boards: plain, network: s.store.om.network });
		assert.equal(fallen.kind, "mac");
	} finally {
		await s.close();
	}
});

test("3.7.1: fans[].thermostatic.heaters is gone from what the board serves, and was there on 3.6.3", async () => {
	for (const line of LINES) {
		const s = await connect(line, "rr");
		try {
			const fan = (s.store.om.fans.find(f => f !== null) as unknown as { thermostatic: Record<string, unknown> });
			assert.equal("heaters" in fan.thermostatic, line.line === "3.6", line.firmware);
		} finally {
			await s.close();
		}
	}
});
