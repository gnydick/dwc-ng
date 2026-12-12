import { createBaseModel, stripIdentity, POLLED_KEYS, AMBIENT, type Om } from "./snapshot.ts";
import { VirtualSD, type ConfigSeedVersion } from "./files.ts";
import { executeGCode } from "./gcode.ts";
import { AccelBank, advanceCaptures } from "./accelerometer.ts";
import { bindAxes, moveToUser } from "./axisPosition.ts";
import type { Scenario, ScenarioEvent } from "./scenarios/types.ts";
import { DEFAULT_FIRMWARE, bedHeaterNumbers, bindMotionSystems, shapeModel, unknownFirmware, type FirmwareVersion } from "./firmware.ts";

/**
 * The statuses RRF 3.7.1 reports in preference to a feed hold: reading the
 * configuration, flashing, halted and powered down all rank above it
 * (RepRap::GetStatusIndex, src/Platform/RepRap.cpp at tag 3.7.1). Every other
 * status is hidden by one.
 */
const SHOWN_OVER_A_HOLD: readonly string[] = ["starting", "updating", "halted", "off"];

/**
 * Simulated machine: object model + seqs counters + a virtual clock.
 *
 * seqs semantics (mirrors RRF): analog values (temperatures, positions, job
 * progress) change every tick WITHOUT bumping a counter — they travel in the
 * live (`f` flag) projection. Only discrete events bump the owning subtree's
 * counter: heater faults, job start/end, tool config, file changes (via
 * volChanges), resets. The reply counter bumps once per completed G-code.
 */
export class Machine {
	/**
	 * The served model. Assigning one is the only way a model becomes the
	 * served model, and the setter binds its axes (axisPosition.ts) — so a
	 * fresh clone after a reset derives its user positions exactly like the
	 * first one, with no second step to remember.
	 */
	#om!: Om;
	/** The firmware line this machine is, for its whole life (firmware.ts). */
	readonly firmware: FirmwareVersion;
	get om(): Om {
		return this.#om;
	}
	set om(model: Om) {
		bindAxes(model);
		bindMotionSystems(model, this.firmware);
		this.bindStatus(model);
		this.#om = model;
	}
	/** A feed hold is active. Only `feedHold` sets it, and only at 3.7.1. */
	#feedHeld = false;
	get feedHeld(): boolean {
		return this.#feedHeld;
	}

	/**
	 * Make `state.status` report a feed hold without storing one.
	 *
	 * @invariant held-status-is-a-view-over-the-status-beneath
	 * @rung 6  choke-point — the om setter is the only way a model becomes the
	 *          served model and it binds every one here, so state.status is an
	 *          accessor: reads answer "held" while the hold flag is set (unless
	 *          the status beneath outranks a hold), and writes go to the status
	 *          beneath. The hold flag is private to Machine, set only by
	 *          feedHold, whose 3.6.3 arm cannot set it, and cleared only by
	 *          releaseFeedHold, finishJob and reset. So there is no saved
	 *          "status before the hold" to go stale: a handler that writes
	 *          state.status during a hold (M112 halting, a job ending) changes
	 *          what the release goes back to, and a 3.6.3 machine has no way
	 *          to read "held"
	 * @why the firmware does not have a held state among the others either: it
	 *      reports held while the hold is active and whatever the pause and
	 *      print states say once it is not ("If the job was paused before the
	 *      hold, it stays paused"). Storing "held" in the field would need the
	 *      old status remembered beside it, and every one of the handlers that
	 *      write the field directly would have to know to update the copy
	 * @debt promotion to 7 needs a typed model: Om is Record<string, any>, so
	 *       nothing at compile time stops a handler replacing om.state with a
	 *       fresh object that has no accessor (the same limit as
	 *       motion-system-mirrors-are-read-not-stored in firmware.ts).
	 */
	private bindStatus(model: Om): void {
		const state = model.state as Om | undefined;
		if (state == null) return;
		let beneath: unknown = state.status;
		Object.defineProperty(state, "status", {
			enumerable: true,
			configurable: true,
			get: (): unknown => (this.#feedHeld && !SHOWN_OVER_A_HOLD.includes(String(beneath)) ? "held" : beneath),
			set: (next: unknown): void => { beneath = next; },
		});
	}
	sd: VirtualSD;
	seqs: Record<string, number> = {};
	volSeqs: number[];
	/** Pristine model restored on reset (base or loaded capture). */
	private readonly pristine: Om;
	replySeq = 0;
	/** Simulated ms since power-up. */
	now = 0;
	/** While now < outageUntil the server drops connections (network loss). */
	outageUntil = 0;
	scenario: Scenario | null = null;

	/** G90/G91 axis positioning mode (false = absolute). Modal — persists
	 * across codes, exactly like RRF. A jog relies on this being honoured. */
	axesRelative = false;
	/** M82/M83 extruder positioning mode (false = absolute). */
	extruderRelative = false;
	/** M120/M121 saved-state stack (mode is the part we simulate). */
	private modeStack: Array<{ axesRelative: boolean; extruderRelative: boolean }> = [];
	/**
	 * Modal feedrate in mm/min. G1 without F reuses the last one, exactly as
	 * RRF does — and the accelerometer synth needs the speed of the move it is
	 * capturing, so reading it off the line alone would give 0 for half of a
	 * realistic sequence.
	 */
	feedRateMmPerMin = 6000;
	/** Accelerometer configuration, the pending M956, and the ring the axes have. */
	accel = new AccelBank();

	pushMode(): void {
		this.modeStack.push({ axesRelative: this.axesRelative, extruderRelative: this.extruderRelative });
	}
	popMode(): void {
		const saved = this.modeStack.pop();
		if (saved !== undefined) {
			this.axesRelative = saved.axesRelative;
			this.extruderRelative = saved.extruderRelative;
		}
	}

	/** Server hooks. */
	// `solicited` = the reply is the direct answer to a code the caller just
	// sent (execute()), so it already has a return channel (rr_reply drain,
	// or DSF's POST body). Unsolicited replies (faults, job-end, M118) have
	// no return channel and must be pushed. DSF's messages queue takes only
	// the unsolicited ones — a solicited reply reaching it would double-log,
	// because the connector also emits it from the POST body.
	onReply: ((text: string, solicited: boolean) => void) | null = null;
	onReset: (() => void) | null = null;
	onOutage: (() => void) | null = null;

	private pendingEvents: ScenarioEvent[] = [];
	private rngState = 0x2f6e2b1;
	private bootTime = Date.parse("2026-07-12T12:00:00");
	private messageBoxSeq = 0;

	constructor(scenario?: Scenario, baseModel?: Om, configVersion?: ConfigSeedVersion, frozenScreen?: boolean, unidentified?: boolean, firmware: FirmwareVersion = DEFAULT_FIRMWARE) {
		// Before the first `om` assignment: the setter reads it.
		this.firmware = firmware;
		this.sd = new VirtualSD(configVersion, frozenScreen);
		// Stripped on the PRISTINE model, before `om` is cloned from it: every
		// surface (rr_model, the DSF REST routes, the WS push loop) reads `om`,
		// and a scenario reset re-clones from `pristine`, so stripping at any
		// serve site would leave a path that hands the identity back.
		// Shaped for the firmware line here, once, for the same reason: every
		// model a surface serves is a clone of `pristine` (firmware.ts
		// model-shape-follows-firmware).
		const shaped = shapeModel(baseModel ?? createBaseModel(), firmware);
		this.pristine = unidentified === true ? stripIdentity(shaped) : shaped;
		this.om = structuredClone(this.pristine);
		this.volSeqs = (this.om.volumes as Om[]).map(() => 0);
		for (const key of POLLED_KEYS) this.seqs[key] = 1;
		if (scenario !== undefined) {
			this.scenario = scenario;
			this.pendingEvents = [...(scenario.events ?? [])].sort((a, b) => a.at - b.at);
			scenario.init?.(this);
		}
	}

	bump(key: string): void {
		this.seqs[key] = (this.seqs[key] ?? 0) + 1;
	}

	/** Monotonic across the machine's life: a stale M292 must never match a
	 *  later box, so seqs are never reused even after a box is dismissed. */
	nextMessageBoxSeq(): number {
		return this.messageBoxSeq++;
	}

	bumpVolume(index = 0): void {
		this.volSeqs[index] = (this.volSeqs[index] ?? 0) + 1;
	}

	/** Emit an UNSOLICITED reply / console message (fault, job-end, M118):
	 *  no caller is holding a return value for it, so every transport pushes. */
	emitReply(text: string): void {
		this.replySeq++;
		this.onReply?.(text, false);
	}

	/**
	 * Execute a G/M/T-code and emit its reply. The ONE execution authority
	 * for both HTTP dialects: rr_gcode ignores the return (its clients drain
	 * rr_reply), POST /machine/code answers with it directly. The emit is
	 * marked SOLICITED so DSF's messages queue skips it — the DSF connector
	 * delivers this reply from the POST body, not the WS.
	 */
	execute(code: string): string {
		const reply = executeGCode(this, code);
		this.replySeq++;
		this.onReply?.(reply, true);
		return reply;
	}

	get outageActive(): boolean {
		return this.now < this.outageUntil;
	}

	requestOutage(durationMs: number): void {
		this.outageUntil = this.now + durationMs;
		this.onOutage?.();
	}

	/** Simulate a firmware reset (M999): uptime restarts, sessions die. */
	reset(): void {
		const sd = this.sd; // SD card contents survive a reboot
		this.om = structuredClone(this.pristine);
		this.sd = sd;
		this.now = 0;
		this.axesRelative = false;
		this.extruderRelative = false;
		this.modeStack = [];
		this.feedRateMmPerMin = 6000;
		this.#feedHeld = false;
		// The board forgets its M955/M956 state across a reset; the carriage
		// does not forget how it rings, so the modes survive.
		this.accel.reset();
		for (const key of POLLED_KEYS) this.bump(key);
		this.onReset?.();
	}

	/** Small deterministic noise so charts look alive but tests stay stable. */
	private noise(): number {
		this.rngState = (this.rngState * 48271) % 0x7fffffff;
		return (this.rngState / 0x7fffffff - 0.5) * 0.1;
	}

	/** Advance simulated time, integrating temperatures, job progress, clock. */
	advance(ms: number): void {
		this.now += ms;
		const state = this.om.state;
		state.upTime = Math.floor(this.now / 1000);
		state.msUpTime = this.now % 1000;
		state.time = new Date(this.bootTime + this.now).toISOString().slice(0, 19);

		this.advanceHeaters(ms);
		this.advanceFans();
		this.advanceJob(ms);
		// An accelerometer capture is not over when the move is: the samples come
		// back off the toolboard afterwards, and only then do runs/points move.
		advanceCaptures(this);

		// Fire due scenario events (once each)
		while (this.pendingEvents.length > 0 && this.pendingEvents[0]!.at <= this.now) {
			this.pendingEvents.shift()!.run(this);
		}
	}

	private advanceHeaters(ms: number): void {
		const heaters: Om[] = this.om.heat.heaters;
		const beds = bedHeaterNumbers(this.om, this.firmware);
		heaters.forEach((heater, index) => {
			if (heater === null) return;
			const isBed = beds.includes(index);
			let target = AMBIENT;
			if (heater.state === "active") target = heater.active;
			else if (heater.state === "standby") target = heater.standby;
			// A faulted heater is powered off: it can only cool
			if (heater.state === "fault") target = AMBIENT;
			// A heater can't cool below ambient (e.g. captured beds sit at
			// state "active" with target 0 — they idle at ambient, not 0°C)
			target = Math.max(target, AMBIENT);
			// A badly tuned heater settles ABOVE its setpoint. Opt-in per heater
			// (scenarios/snapshots set `overshoot`), because the UI has states
			// for running warm and running hot that an ideal first-order model
			// can never reach — and an alarm state you cannot produce on the
			// bench is one nobody has actually looked at.
			const overshoot = typeof heater.overshoot === "number" ? heater.overshoot : 0;
			if (overshoot !== 0 && target > AMBIENT) target += overshoot;
			const heating = target > heater.current;
			const tau = isBed ? (heating ? 60 : 180) : heating ? 20 : 45;
			const k = 1 - Math.exp(-ms / 1000 / tau);
			heater.current += (target - heater.current) * k + this.noise();
			heater.avgPwm = heater.state === "active" || heater.state === "standby"
				? Math.max(0, Math.min(1, (target - AMBIENT) > 0 ? (heating ? 1 : 0.25) : 0))
				: 0;
			const sensor = this.om.sensors.analog[heater.sensor];
			if (sensor) sensor.lastReading = Math.round(heater.current * 10) / 10;
		});
	}

	private advanceFans(): void {
		for (const fan of this.om.fans as Om[]) {
			if (fan === null) continue;
			// Thermostatic fans follow their sensor; others follow the request
			if (fan.thermostatic.sensors.length > 0) {
				const low = fan.thermostatic.lowTemperature ?? 45;
				const hot = (fan.thermostatic.sensors as number[]).some(
					s => (this.om.sensors.analog[s]?.lastReading ?? 0) >= low,
				);
				fan.actualValue = hot ? 1 : 0;
			} else {
				fan.actualValue = fan.requestedValue;
			}
		}
	}

	private advanceJob(ms: number): void {
		const job = this.om.job;
		if (this.om.state.status !== "processing" || job.file === null) return;

		const rate = job.file.size / job.file.printTime; // bytes per second
		job.filePosition = Math.min(job.file.size, (job.filePosition ?? 0) + (rate * ms) / 1000);
		job.duration = (job.duration ?? 0) + ms / 1000;
		const fraction = job.file.size > 0 ? job.filePosition / job.file.size : 0;
		job.layer = Math.max(1, Math.min(job.file.numLayers, Math.ceil(fraction * job.file.numLayers)));
		job.layerTime = (job.layerTime ?? 0) + ms / 1000;

		// Extruded length lags the byte position slightly (flow eases in), so the
		// filament- and file-based estimates diverge the way a real board's do
		// instead of tracking each other exactly.
		const flowFraction = Math.pow(fraction, 1.12);
		job.rawExtrusion = (job.file.filament[0] ?? 0) * flowFraction;

		// Three genuinely independent estimates, mirroring RRF: file from byte
		// position, filament from extruded length, slicer as a fixed budget
		// counting down by wall-clock. They agree at the end, disagree in between.
		job.timesLeft.file = Math.max(0, Math.round(job.file.printTime * (1 - fraction)));
		job.timesLeft.filament = Math.max(0, Math.round(job.file.printTime * (1 - flowFraction)));
		job.timesLeft.slicer = Math.max(0, Math.round(job.file.printTime - job.duration));

		// Nozzle wanders across the bed; Z tracks the layer
		const extruder = this.om.move.extruders[0];
		extruder.rawPosition = job.rawExtrusion;
		extruder.position = job.rawExtrusion;
		const [x, y, z] = this.om.move.axes;
		const t = this.now / 1000;
		const prevX = x.machinePosition ?? 0;
		const prevY = y.machinePosition ?? 0;
		// The path a job's G-code describes is in USER coordinates: the nozzle
		// goes there, and the carriage goes wherever the tool's offset puts it.
		moveToUser(this.om, x, Math.round((110 + 80 * Math.sin(t / 3)) * 1000) / 1000);
		moveToUser(this.om, y, Math.round((95 + 70 * Math.cos(t / 4)) * 1000) / 1000);
		moveToUser(this.om, z, Math.round(job.layer * job.file.layerHeight * 1000) / 1000);

		this.advanceCurrentMove(ms, x.machinePosition - prevX, y.machinePosition - prevY);

		if (job.filePosition >= job.file.size) this.finishJob(false);
	}

	/**
	 * move.currentMove while a job runs.
	 *
	 * requestedSpeed is the commanded feedrate scaled by M220 (so changing the
	 * speed factor visibly moves it). topSpeed is the speed the simulated
	 * nozzle ACTUALLY covered this tick, derived from the XY delta of the
	 * sin/cos path — it therefore falls below requested wherever the path
	 * turns, the way a real planner's does, rather than tracking it exactly.
	 * A UI that renders the two on top of each other is not reading them live.
	 */
	private advanceCurrentMove(ms: number, dx: number, dy: number): void {
		const current: Om = this.om.move.currentMove;
		if (ms <= 0) return;
		const nominalFeedrate = 120; // mm/s, the commanded speed before M220
		const requested = nominalFeedrate * (this.om.move.speedFactor ?? 1);
		const achieved = (Math.hypot(dx, dy) * 1000) / ms;
		current.requestedSpeed = Math.round(requested * 10) / 10;
		// The planner never exceeds what was asked for.
		current.topSpeed = Math.round(Math.min(requested, achieved) * 10) / 10;
		const extruder = this.om.move.extruders[0];
		const area = Math.PI * Math.pow((extruder?.filamentDiameter ?? 1.75) / 2, 2);
		// mm/s of filament for roughly a 0.4x0.2 bead at the achieved speed.
		current.extrusionRate = area > 0
			? Math.round((current.topSpeed * 0.4 * 0.2 / area) * 100) / 100
			: 0;
	}

	private clearCurrentMove(): void {
		const current: Om = this.om.move.currentMove;
		current.requestedSpeed = 0;
		current.topSpeed = 0;
		current.extrusionRate = 0;
	}

	startJob(path: string): boolean {
		const info = this.sd.fileInfo.get(path);
		if (info === undefined) return false;
		const job = this.om.job;
		job.file = structuredClone(info);
		job.filePosition = 0;
		job.duration = 0;
		job.layer = 0;
		job.layerTime = 0;
		job.warmUpDuration = 0;
		job.layers = [];
		job.rawExtrusion = 0;
		this.om.state.status = "processing";
		// A print heats up and homes: reflect that
		this.om.heat.heaters[0].active = 60;
		this.om.heat.heaters[0].state = "active";
		this.om.heat.heaters[1].active = 210;
		this.om.heat.heaters[1].state = "active";
		this.om.state.currentTool = 0;
		this.om.tools[0].state = "active";
		this.om.fans[0].requestedValue = 0.8;
		for (const axis of this.om.move.axes) axis.homed = true;
		this.bump("job");
		this.bump("state");
		this.bump("heat");
		this.bump("tools");
		return true;
	}

	pauseJob(): void {
		if (this.om.state.status !== "processing") return;
		this.om.state.status = "paused";
		this.bump("state");
	}

	/**
	 * M25.1, feed hold. RRF 3.7.1 and later only (reference/3.7/duet-gcode.md,
	 * M25.1): motion stops, nothing is discarded, no macro runs, heaters are
	 * left alone, and the status is "held" until M24.
	 *
	 * RRF 3.6.3 has no such code. Its M-code handler sends a code with a
	 * fraction it does not implement to a macro file of that name, and with no
	 * M25.1.g answers a warning (src/GCodes/GCodes2.cpp at tag 3.6.3:
	 * HandleMcode, TryMacroFile, HandleResult). The mock runs no macros.
	 *
	 * "M25.1 S1" is stop and abort (same section): "the motion stops in the same
	 * way but nothing is kept. A job in progress is aborted, which turns all
	 * heaters off without running stop.g or cancel.g, and all running macros
	 * are aborted. The motors stay energised and the axes stay homed". Here
	 * that is `abortJob` plus the end of any hold — nothing is kept, so there
	 * is nothing for M24 to carry on with.
	 *
	 * Not modelled: the hold stops only the job, the one motion the mock has
	 * that takes time. A G0/G1 from a console is applied whole when it
	 * arrives, so there is never a queued move for S1 to discard, and the mock
	 * runs no macros for it to abort.
	 */
	feedHold(abort: boolean): string {
		switch (this.firmware) {
			case "3.6.3":
				return "Warning: M25.1: Command is not supported";
			case "3.7.1":
				if (abort) {
					this.abortJob();
					// With no job there was nothing for abortJob to end, and a
					// hold with no job is still a hold.
					if (this.#feedHeld) {
						this.#feedHeld = false;
						this.bump("state");
					}
					return "";
				}
				if (this.#feedHeld) return "";
				this.#feedHeld = true;
				this.bump("state");
				return "";
			default:
				return unknownFirmware(this.firmware);
		}
	}

	/**
	 * End the print file where it is, with no macro run.
	 *
	 * The one thing both of the Shaping screen's ABORT codes do to a job
	 * (GIT_254): `M25.1 S1` at 3.7.1 ("abort the current job") and the `abort`
	 * meta-command at either line ("the current print file (if any) to be
	 * terminated"). One method, so the two cannot come to mean different
	 * things to the object model.
	 *
	 * It is `finishJob(true)` and nothing more, which is right for what the
	 * documentation states — the job is gone, the status is idle, and M25.1's
	 * "turns all heaters off" is what finishJob already does. What a real
	 * board reports in `job.lastFileAborted` and `job.lastFileCancelled`
	 * afterwards is unmeasured; the mock reports them as it does for M0
	 * (docs/mock-parity.md).
	 */
	abortJob(): void {
		this.finishJob(true);
	}

	/**
	 * M24 during a feed hold only releases the hold: the status goes back to
	 * whatever is beneath it, so a job paused before the hold is still paused
	 * (reference/3.7/duet-gcode.md, M24). False when there was no hold.
	 */
	releaseFeedHold(): boolean {
		if (!this.#feedHeld) return false;
		this.#feedHeld = false;
		this.bump("state");
		return true;
	}

	resumeJob(): void {
		if (this.om.state.status !== "paused") return;
		this.om.state.status = "processing";
		this.bump("state");
	}

	finishJob(cancelled: boolean): void {
		const job = this.om.job;
		if (job.file === null) return;
		const name: string = job.file.fileName;
		job.lastFileName = name;
		job.lastFileCancelled = cancelled;
		job.lastFileAborted = false;
		job.lastFileSimulated = false;
		job.lastDuration = Math.round(job.duration ?? 0);
		job.file = null;
		job.filePosition = null;
		job.duration = null;
		job.layer = null;
		job.layerTime = null;
		job.timesLeft = { filament: null, file: null, slicer: null };
		// Stopping the moves ends a feed hold with them ("M0 cancels a held job").
		this.#feedHeld = false;
		this.om.state.status = "idle";
		// A stopped machine reports zeros, not the last move's speeds.
		this.clearCurrentMove();
		this.om.heat.heaters[0].active = 0;
		this.om.heat.heaters[0].state = "off";
		this.om.heat.heaters[1].active = 0;
		this.om.heat.heaters[1].state = "off";
		this.om.fans[0].requestedValue = 0;
		this.bump("job");
		this.bump("state");
		if (!cancelled) {
			this.emitReply(`Finished printing file ${name}, print time was ${formatDuration(job.lastDuration)}`);
		}
	}

	/** Put a heater into the fault state (heater fault event). */
	faultHeater(index: number): void {
		const heater = this.om.heat.heaters[index];
		if (!heater) return;
		heater.state = "fault";
		this.bump("heat");
		if (this.om.state.status === "processing") this.pauseJob();
		this.emitReply(
			`Error: Heater ${index} fault: temperature rising much more slowly than the expected 1.8°C/sec`,
		);
	}
}

function formatDuration(seconds: number): string {
	const h = Math.floor(seconds / 3600);
	const m = Math.floor((seconds % 3600) / 60);
	const s = Math.floor(seconds % 60);
	return `${h}h ${m}m ${s}s`;
}
