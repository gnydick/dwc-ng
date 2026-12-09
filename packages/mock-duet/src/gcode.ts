import type { Machine } from "./machine.ts";
import { readParams } from "./gcodeParams.ts";
import { executeM593, executeM955, executeM956, onMove } from "./accelerometer.ts";
import { bedHeaterNumbers } from "./firmware.ts";
import { moveToMachine, moveToUser } from "./axisPosition.ts";

/**
 * Minimal G-code interpreter — just enough to make an interactive UI feel
 * real: temperatures, fans, homing, moves, tool selection, job control and
 * the common report codes. Everything else succeeds silently with an empty
 * reply, exactly like most codes on a real board.
 */
export function executeGCode(machine: Machine, source: string): string {
	// rr_gcode may carry several newline-separated commands (e.g. the jog
	// bundle "M120\nG91\nG1 X10\nM121"). RRF runs every line; so do we, and
	// concatenate their non-empty replies the way the shared reply buffer would.
	const replies: string[] = [];
	for (const line of source.split("\n")) {
		const reply = executeLine(machine, line);
		if (reply !== "") replies.push(reply);
	}
	return replies.join("\n");
}

function executeLine(machine: Machine, line: string): string {
	const code = stripComment(line).trim();
	if (code === "") return "";

	// The `abort` meta-command (GIT_254). A line that BEGINS with a recognised
	// keyword is a meta-command rather than a G/M/T code
	// (reference/duet-gcode.md, "Conditional execution, loops, and other
	// command words"), so it is matched here, before the line is read as a
	// code — and as written, lower-case, which is how the keywords are listed.
	// "This causes all nested macros and the current print file (if any) to be
	// terminated" (docs.duet3d.com, Gcode_meta_commands). The mock runs no
	// macros, so the print file is the whole of it. The same at both firmware
	// lines. `abort` is the only keyword modelled; its optional message is not.
	if (code.split(/\s+/)[0] === "abort") {
		machine.abortJob();
		return "";
	}

	const word = code.split(/\s+/)[0]!.toUpperCase();
	// One parameter grammar for every code (gcodeParams.ts). These are the
	// names the handlers below already used, bound to it.
	const p = readParams(code, word);
	const param = p.num;
	const quoted = p.anyQuoted;
	const quotedParam = p.quoted;
	const quotedList = p.strings;
	const om = machine.om;

	// Tool change: T0 / T-1
	if (/^T-?\d+$/.test(word)) {
		const n = parseInt(word.slice(1), 10);
		return selectTool(machine, n);
	}

	switch (word) {
		case "G0":
		case "G1": {
			const before = planePosition(machine);
			const feed = param("F");
			if (feed !== null && feed > 0) machine.feedRateMmPerMin = feed;
			for (const axis of om.move.axes) {
				const v = param(axis.letter);
				if (v === null) continue;
				// Modal: in relative mode (G91) the word is a delta, not a target.
				// Either way it is a USER coordinate — the selected tool's offset
				// decides where the carriage goes (axisPosition.ts).
				moveToUser(om, axis, machine.axesRelative ? axis.userPosition + v : v);
			}
			const e = param("E");
			if (e !== null) {
				const extruder = om.move.extruders[0];
				const pos = machine.extruderRelative ? extruder.position + e : e;
				extruder.rawPosition = extruder.position = pos;
			}
			const after = planePosition(machine);
			onMove(machine, after.x - before.x, after.y - before.y, machine.feedRateMmPerMin / 60);
			return "";
		}
		// G10 is three commands (reference/duet-gcode.md, G10). With neither L
		// nor P it is a retract; L2/L20 set a workplace origin. Neither is
		// modelled, so both stay the silent no-ops they were. What is left is
		// the tool form: axis letters set the tool's offsets, R/S its
		// temperatures, and one line may carry both.
		case "G10": {
			const mode = param("L");
			const named = param("P");
			if (mode === null && named === null) return "";
			if (mode !== null && mode !== 1) return "";
			// "Tool number (default: current tool)".
			const tool = om.tools[named ?? om.state.currentTool];
			if (!tool) return "";
			const s = param("S"), r = param("R");
			if (s !== null || r !== null) setToolHeater(machine, tool.number, s, r);
			let changed = false;
			om.move.axes.forEach((axis: any, index: number) => {
				const v = param(axis.letter);
				if (v === null) return;
				// Indexed by move.axes index. Nothing else is written: the user
				// position is a reading of the offset, so it has already moved.
				tool.offsets[index] = v;
				changed = true;
			});
			// offsets is not in the live projection — the UI learns of it only
			// by refetching tools, which it does when seqs.tools moves.
			if (changed) machine.bump("tools");
			return "";
		}
		case "G90": machine.axesRelative = false; return "";
		case "G91": machine.axesRelative = true; return "";
		case "M82": machine.extruderRelative = false; return "";
		case "M83": machine.extruderRelative = true; return "";
		case "M120": machine.pushMode(); return "";
		case "M121": machine.popMode(); return "";
		/**
		 * @invariant g28-axis-set-from-model
		 * @rung 4  static-analysis test (test/gcode-derivation.test.ts) reads this
		 *          case's own source text and fails the suite if a quoted axis
		 *          letter is reintroduced into it. Nothing in TypeScript forbids
		 *          writing `letter === "X"` here, so the source scan is what is
		 *          actually holding this today, not a decoration on top of it.
		 * @why G28 used to filter a hardcoded ["X","Y","Z"] against the code's
		 *      letters — a second, independent statement of "what axes exist"
		 *      that inevitably disagreed with the object model on any machine
		 *      with more axes (the bundled 7-axis toolchanger: X Y Z U V W C),
		 *      and silently homed X/Y/Z for any letter it didn't recognise.
		 *      Deriving the set from om.move.axes at the one call site removes
		 *      the second statement instead of reconciling it (technique 8,
		 *      derive-don't-duplicate) — there is nothing left to disagree with.
		 * @debt promotion to 7 is a branded AxisLetter type mintable only by
		 *       looking one up in om.move.axes, so a handler can never hold a
		 *       letter value the model doesn't have; that closes the gap the
		 *       source scan can only detect after the fact.
		 */
		case "G28": {
			const tail = code.slice(word.length).trim();
			const requested = tail === ""
				? []
				: tail.split(/\s+/)
					.map(token => /^[A-Za-z]/.exec(token)?.[0]?.toUpperCase())
					.filter((letter): letter is string => letter !== undefined);

			const homeAxis = (axis: any) => {
				axis.homed = true;
				// An endstop is a physical place: the MACHINE position is min.
				moveToMachine(axis, axis.min);
			};

			// Bare G28 homes every axis the model declares. This fallback is
			// load-bearing (home-everything is the only meaning of no letters),
			// re-sourced from om.move.axes rather than the old literal list.
			if (requested.length === 0) {
				for (const axis of om.move.axes) homeAxis(axis);
				return "";
			}

			// A letter naming an axis this machine does not have must error, not
			// silently fall through to homing something else — that fallthrough
			// is exactly what turned "G28 U" into "home X/Y/Z" before this fix.
			const unknown = requested.filter(letter => !om.move.axes.some((axis: any) => axis.letter === letter));
			if (unknown.length > 0) {
				return `Error: G28: axis '${unknown.join("', '")}' not found`;
			}

			for (const axis of om.move.axes) {
				if (requested.includes(axis.letter)) homeAxis(axis);
			}
			return "";
		}
		case "M104":
		case "M109": {
			const s = param("S");
			// M104/M109 have no mode parameter: setting a temperature IS turning
			// the heater on. That legacy conflation is exactly what M568's A
			// parameter separates, so only this pair sets the mode as a side
			// effect — M568 S below does not.
			if (s !== null) {
				const tool = currentToolNumber(machine);
				setToolHeater(machine, tool, s, null);
				setToolMode(machine, tool, s > 0 ? 2 : 0);
			}
			return "";
		}
		case "M568": {
			// P defaults to the current tool. S/R are the setpoints, A is the mode
			// (0 off / 1 standby / 2 active) — and A is INDEPENDENT of S/R: the UI
			// sends the setpoint and the mode as two separate commands, so an
			// A-only M568 has to be honoured on its own.
			const tool = param("P") ?? currentToolNumber(machine);
			const s = param("S"), r = param("R"), a = param("A");
			if (s !== null || r !== null) setToolHeater(machine, tool, s, r);
			if (a !== null) setToolMode(machine, tool, a);
			return "";
		}
		case "M140":
		case "M190": {
			const s = param("S");
			if (s !== null) {
				const bed = om.heat.heaters[bedHeaterNumbers(om, machine.firmware)[0] ?? -1];
				bed.active = s;
				bed.state = s > 0 ? "active" : "off";
			}
			return "";
		}
		// Filament load/unload. The card that drives these reads what is loaded
		// straight from move.extruders[].filament, so a mock that accepted them
		// silently left every row saying "nothing loaded" forever and the
		// Unload buttons permanently dead.
		case "M701": {
			const name = quotedParam("S") ?? quoted();
			if (name !== null) setFilament(machine, name);
			return "";
		}
		case "M702": {
			setFilament(machine, "");
			return "";
		}
		// Applies the loaded filament's own config.g. Nothing in the model
		// changes, so an empty reply is the whole of it — but it is named here
		// rather than falling through, because the pair above would be a lie
		// without it.
		case "M703": return "";
		case "M106": {
			const p = param("P") ?? 0;
			const s = param("S") ?? 255;
			const fan = om.fans[p];
			if (fan) fan.requestedValue = Math.min(1, s > 1 ? s / 255 : s);
			return "";
		}
		// Speed and extrusion factors. The object model carries them as
		// FRACTIONS (1 = 100%) while the G-code takes percent, so S120 stores
		// 1.2 - sending the percent straight through would report 12000%.
		case "M220": {
			const s = param("S");
			if (s !== null) om.move.speedFactor = s / 100;
			return "";
		}
		// Printing (P) and travel (T) acceleration; S is the deprecated form
		// that sets both (reference/duet-gcode.md, M204). The 3.6 homes are the
		// stored fact at both firmware lines: in 3.7.1 mode
		// `move.motionSystems[0]` reads them through bindMotionSystems
		// (firmware.ts), so the two cannot disagree and nothing is written
		// twice here. Neither field travels in the live projection, so the bump
		// is what tells a seqs-driven client to refetch move.
		case "M204": {
			const both = param("S");
			const printing = param("P") ?? both;
			const travel = param("T") ?? both;
			if (printing !== null) om.move.printingAcceleration = printing;
			if (travel !== null) om.move.travelAcceleration = travel;
			if (printing !== null || travel !== null) machine.bump("move");
			return "";
		}
		case "M221": {
			const s = param("S");
			const extruder = om.move.extruders[param("D") ?? 0];
			if (s !== null && extruder) extruder.factor = s / 100;
			return "";
		}
		// M486 P<n> cancels object n, U<n> un-cancels it (reference/dwc
		// GCodeViewer.vue:915). Cancelling does not stop the print: RRF keeps
		// going and skips that object's moves, which is the whole point.
		case "M486": {
			const objects = om.job?.build?.objects;
			if (!Array.isArray(objects)) return "";
			const cancel = param("P");
			const resume = param("U");
			let changed = false;
			if (cancel !== null && objects[cancel]) { objects[cancel].cancelled = true; changed = true; }
			if (resume !== null && objects[resume]) { objects[resume].cancelled = false; changed = true; }
			// Bump the owning subtree's counter, as RRF does. Without it the
			// mutation is invisible: the connector is seqs-driven and only
			// re-fetches `job` when its sequence number moves, so the UI would
			// keep showing the old cancelled flags forever.
			if (changed) machine.bump("job");
			return "";
		}
		case "M107": {
			const fan = om.fans[0];
			if (fan) fan.requestedValue = 0;
			return "";
		}
		case "M114": {
			const pos = om.move.axes
				.map((a: any) => `${a.letter}:${a.userPosition.toFixed(3)}`)
				.join(" ");
			const e = om.move.extruders[0].position.toFixed(3);
			return `${pos} E:${e} Count ${om.move.axes.map((a: any) => Math.round(a.machinePosition * a.stepsPerMm)).join(" ")}`;
		}
		case "M118":
			// Macros talk to the operator with M118 S"..." — echoing it is what
			// makes the console testable against a realistic toolchanger macro.
			return quoted() ?? "";
		case "M115":
			return (
				"FIRMWARE_NAME: RepRapFirmware for Duet 3 Mini 5+ FIRMWARE_VERSION: 3.6.3 " +
				"ELECTRONICS: Duet 3 Mini 5+ FIRMWARE_DATE: 2026-01-15"
			);
		case "M32": {
			const name = quoted();
			if (name === null) return "Error: M32: missing file name";
			const path = name.startsWith("0:") || name.startsWith("/") ? name : `0:/gcodes/${name}`;
			return machine.startJob(path) ? `File ${path} selected for printing` : `Error: GCode file "${name}" not found`;
		}
		// During a feed hold M24 releases the hold and does nothing else; M25
		// is refused (reference/3.7/duet-gcode.md, M24 and M25; the refusal's
		// text is RRF 3.7.1 src/GCodes/GCodes2.cpp, case 25). A hold exists
		// only on a 3.7.1 machine (Machine.feedHold), so at 3.6.3 both are the
		// plain resume and pause they always were.
		case "M24":
			if (machine.releaseFeedHold()) return "";
			machine.resumeJob();
			return "";
		case "M25":
			if (machine.feedHeld) return "Error: M25: Cannot pause while a feed hold is active";
			machine.pauseJob();
			return "";
		case "M25.1":
			return machine.feedHold(param("S") === 1);
		case "M0":
		case "M2":
			// RRF 3.7.1 GCodes2.cpp case 0: a hold with no print is not cancelled;
			// the board refuses and the hold stays until M24.
			if (machine.feedHeld && om.job.file === null) return `Error: ${code}: Pause the print before attempting to cancel it`;
			if (om.state.status === "paused" || om.state.status === "processing" || om.state.status === "held") machine.finishJob(true);
			return "";
		// Clear a latched heater fault. RRF refuses to heat until this runs, so
		// a mock that ignores it would make the UI's reset look like it worked.
		case "M562": {
			const index = param("P");
			const heaters = om.heat.heaters as Array<{ state: string } | null>;
			if (index === null) {
				for (const h of heaters) if (h?.state === "fault") h.state = "off";
			} else {
				const heater = heaters[index];
				if (!heater) return `Error: Heater ${index} does not exist`;
				if (heater.state !== "fault") return "";
				heater.state = "off";
			}
			machine.bump("heat");
			return "";
		}
		// Accelerometer and input shaping. The strings and the physics live in
		// accelerometer.ts so the reply, the object model and the synthesized
		// capture cannot drift apart.
		case "M593": return executeM593(machine, p);
		case "M955": return executeM955(machine, p);
		case "M956": return executeM956(machine, p);
		case "M112":
			om.state.status = "halted";
			machine.bump("state");
			return "";
		case "M999":
			machine.reset();
			return "";
		case "M550": {
			const name = quoted();
			if (name !== null) {
				om.network.name = name;
				machine.bump("network");
			}
			return "";
		}
		// Blocking prompt. On a real board modes >= 2 SUSPEND the running macro
		// until M292 arrives, so the mock has to model the wait, not just the text
		// — otherwise a UI that never answers looks like it works.
		case "M291": {
			const mode = param("S") ?? 1;
			om.state.messageBox = {
				mode,
				seq: machine.nextMessageBoxSeq(),
				title: quotedParam("R") ?? "",
				message: quotedParam("P") ?? "",
				axisControls: param("J"),
				cancelButton: mode === 3 || (param("B") ?? 0) === 1,
				choices: quotedList("K"),
				default: param("F"),
				min: param("L"),
				max: param("H"),
				timeout: param("T") ?? 0,
			};
			machine.bump("state");
			return "";
		}
		// RRF ignores an M292 whose S doesn't match the open box; mirroring that
		// is the only way the UI's seq echoing is actually exercised here.
		case "M292": {
			const open = om.state.messageBox as { seq: number } | null;
			if (open === null) return "";
			const seq = param("S");
			if (seq !== null && seq !== open.seq) return "";
			om.state.messageBox = null;
			machine.bump("state");
			return "";
		}
		default:
			return "";
	}
}

/** X and Y as the machine currently has them — the plane a capture rings in. */
function planePosition(machine: Machine): { x: number; y: number } {
	const axes = machine.om.move.axes as Array<{ letter: string; machinePosition: number }>;
	const at = (letter: string): number => axes.find(a => a.letter === letter)?.machinePosition ?? 0;
	return { x: at("X"), y: at("Y") };
}

function stripComment(line: string): string {
	let inQuotes = false;
	for (let i = 0; i < line.length; i++) {
		if (line[i] === '"') inQuotes = !inQuotes;
		else if (line[i] === ";" && !inQuotes) return line.slice(0, i);
	}
	return line;
}

/**
 * `T<n>`, including the MOTION a tool change makes.
 *
 * A change runs `tfree`, `tpre` and `tpost` (reference/duet-gcode.md, T), which
 * on a toolchanger send the carriage to the dock and back. The mock has no
 * macro engine — `M98` is one of §1's silent no-ops — so what it models is the
 * one consequence anything driving the machine has to plan around: after a
 * change, the head is NOT where it was.
 *
 * That is deliberately the harder behaviour. A mock that left the carriage put
 * could not tell a caller that plans its own approach from one that assumes a
 * tool change is free, and #51 is exactly a feature whose correctness turns on
 * that difference. Selecting the tool that is already active does nothing at
 * all — no macros, no motion — which is what the firmware documents and what
 * lets a caller skip a redundant `T` and still be right.
 *
 * The dock is the far corner of each planar axis's own declared travel, so a
 * seven-axis capture and a three-axis scenario each park somewhere real for the
 * machine they describe rather than at a number written down here. Unhomed axes
 * are left alone: there is no position to move from.
 */
function parkAtDock(machine: Machine): void {
	for (const axis of machine.om.move.axes) {
		if (axis.letter !== "X" && axis.letter !== "Y") continue;
		if (!axis.homed) continue;
		moveToMachine(axis, axis.max);
	}
}

function selectTool(machine: Machine, n: number): string {
	const om = machine.om;
	const tool = om.tools[n];
	if (n >= 0 && !tool) return `Error: Attempt to select non-existent tool ${n}`;
	// RRF: "If Tn is used to select tool n but that tool is already active, the
	// command does nothing."
	if (om.state.currentTool === n) return "";
	om.state.previousTool = om.state.currentTool;
	om.state.currentTool = n >= 0 ? n : -1;
	parkAtDock(machine);
	for (const t of om.tools) {
		if (t === null) continue;
		t.state = t.number === n ? "active" : "off";
		for (const h of t.heaters as number[]) {
			const heater = om.heat.heaters[h];
			if (!heater || heater.state === "fault") continue;
			if (t.number === n) {
				heater.state = heater.active > 0 ? "active" : "off";
			} else {
				heater.state = heater.standby > 0 ? "standby" : "off";
			}
		}
	}
	return "";
}

/** M568/M104 without P act on the current tool; with none selected, tool 0. */
function currentToolNumber(machine: Machine): number {
	return machine.om.state.currentTool >= 0 ? machine.om.state.currentTool : 0;
}

/**
 * The setpoints only. Storing a temperature does NOT change the heater's mode:
 * on a real board M568 S sets the active temperature and leaves the heater
 * where it was, and a UI that sends the setpoint before the mode depends on
 * that — the setpoint click must not switch the heater on by itself.
 *
 * The one exception is the tool that is CURRENT and already active: its heater
 * is tracking its active setpoint, so a new setpoint moves it immediately.
 */
function setToolHeater(machine: Machine, toolNumber: number, active: number | null, standby: number | null): void {
	const om = machine.om;
	const tool = om.tools[toolNumber];
	if (!tool) return;
	for (const h of tool.heaters as number[]) {
		const heater = om.heat.heaters[h];
		if (!heater || heater.state === "fault") continue;
		if (active !== null) {
			heater.active = active;
			tool.active[0] = active;
		}
		if (standby !== null) {
			heater.standby = standby;
			tool.standby[0] = standby;
		}
	}
}

/**
 * Load ("" unloads) filament on the CURRENT tool's extruder. M701/M702 take no
 * tool parameter — a caller that means a particular tool selects it first,
 * which is exactly what the T-code ahead of them in a bundle is for.
 */
function setFilament(machine: Machine, name: string): void {
	const om = machine.om;
	const tool = om.tools[currentToolNumber(machine)];
	if (!tool) return;
	// filamentExtruder, not extruders[0] — it is the field the UI reads back,
	// and the two must not be allowed to name different extruders.
	const extruder = om.move.extruders[tool.filamentExtruder ?? -1];
	if (!extruder) return;
	extruder.filament = name;
	// filament is a RARELY-changing field: it does not travel in the live (`f`)
	// projection, so a client only ever sees it by refetching move — which it
	// only does when seqs.move moves. Without this bump the load succeeds and
	// the UI never learns, which is indistinguishable from it having failed.
	machine.bump("move");
}

/** M568 An — 0 off, 1 standby, 2 active. */
function setToolMode(machine: Machine, toolNumber: number, mode: number): void {
	const om = machine.om;
	const tool = om.tools[toolNumber];
	if (!tool) return;
	const state = mode === 2 ? "active" : mode === 1 ? "standby" : "off";
	tool.state = state;
	for (const h of tool.heaters as number[]) {
		const heater = om.heat.heaters[h];
		// A faulted heater does not leave its fault because someone pressed a
		// mode button — only M562 clears it.
		if (!heater || heater.state === "fault") continue;
		heater.state = state;
	}
}
