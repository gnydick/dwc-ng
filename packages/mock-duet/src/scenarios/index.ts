import type { Machine } from "../machine.ts";
import type { Scenario } from "./types.ts";
import { DEFAULT_MODES, ensureAccelerometer } from "../accelerometer.ts";

export type { Scenario, ScenarioEvent } from "./types.ts";

const idle: Scenario = {
	name: "idle",
	description: "Powered on, homed nothing, everything at ambient.",
	init(machine: Machine) {
		// Tool 0 runs hot on purpose. The UI escalates a mode key's glow at 5°
		// and again at 10° above setpoint, and a perfectly tuned first-order
		// heater never gets there — so on the bench those two states could only
		// ever be reasoned about, never seen. One deliberately badly tuned
		// heater makes them reachable by just switching a tool on.
		const hotend = machine.om.heat.heaters[1];
		if (hotend) hotend.overshoot = 12;
	},
};

const midPrint: Scenario = {
	name: "mid-print",
	description: "Benchy print in progress (~37% through, temps at target).",
	init(machine: Machine) {
		machine.startJob("0:/gcodes/benchy.gcode");
		const job = machine.om.job;
		// Fast-forward: 37% in, temps settled at target
		job.filePosition = Math.floor(job.file.size * 0.37);
		job.duration = Math.floor(job.file.printTime * 0.37);
		job.warmUpDuration = 95;
		machine.om.heat.heaters[0].current = 60.1;
		machine.om.heat.heaters[1].current = 209.8;
		machine.advance(0); // settle derived values (layer, timesLeft, positions)
	},
};

const heaterFault: Scenario = {
	name: "heater-fault",
	description: "Starts heating for a print; hotend faults after 15 s.",
	init(machine: Machine) {
		machine.execute("M140 S60");
		machine.execute("M104 S210");
	},
	events: [
		{
			at: 15_000,
			note: "hotend heater fault",
			run: machine => machine.faultHeater(1),
		},
	],
};

const disconnect: Scenario = {
	name: "disconnect",
	description: "Board drops off the network for 8 s at t=20 s and t=90 s.",
	events: [
		{ at: 20_000, note: "network outage", run: m => m.requestOutage(8_000) },
		{ at: 90_000, note: "network outage", run: m => m.requestOutage(8_000) },
	],
};

const shaping: Scenario = {
	name: "shaping",
	description: "Idle and homed, ringing like the real toolchanger (X 18.1Hz, Y 51.6Hz, 250Hz forced).",
	init(machine: Machine) {
		machine.accel.modes = DEFAULT_MODES;
		// The synthetic base model ships with no accelerometer; the bundled
		// capture already has one on every tool board, so this is a no-op there.
		ensureAccelerometer(machine);
		// A board that has been used for shaping has the folder, empty or not.
		// It is NOT part of the base seed: a board that never ran M956 does not
		// have it, and the UI has to survive listing a directory that is absent.
		machine.sd.ensureDir("0:/sys/accelerometer", String(machine.om.state.time ?? ""));
		// The tool macros the UI's Shaping status card reads its table from
		// (#286): one row per tool, every cell from that tool's tpost file.
		// Three files, so each kind of row can be seen beside the others: an
		// M593 with the comment the UI's SAVE writes beside it, an M593 alone,
		// and a file with no M593. T3 has no file, which is an ordinary machine.
		// test/shaping-tpost-seed.test.ts reads these with the UI's own parser.
		const tposts: Record<number, string[]> = {
			0: ["; tpost0.g", "M116 P0", "; dwc-ng shaping: X 18.1Hz z0.049, Y 51.6Hz z0.075, measured 2026-12-10", 'M593 P"ei2" F52 S0.075'],
			1: ["; tpost1.g", "M116 P1", 'M593 P"zvd" F40 S0.1'],
			2: ["; tpost2.g", "M116 P2"],
		};
		for (const [tool, lines] of Object.entries(tposts)) {
			machine.sd.write(`0:/sys/tpost${tool}.g`, new TextEncoder().encode(`${lines.join("\n")}\n`), String(machine.om.state.time ?? ""));
		}
		// The Shaping Lab refuses to move an unhomed machine, so a scenario
		// that exists to be driven by it starts homed.
		for (const axis of machine.om.move.axes) axis.homed = true;
		machine.bump("move");
	},
};

export const scenarios: Record<string, Scenario> = {
	[idle.name]: idle,
	[midPrint.name]: midPrint,
	[heaterFault.name]: heaterFault,
	[disconnect.name]: disconnect,
	[shaping.name]: shaping,
};
