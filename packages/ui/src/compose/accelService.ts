/**
 * The accelerometer's own service: which sensor a tool is addressed at, what
 * rate and resolution it is running, and the two codes that ask and set.
 *
 * SPLIT OUT OF THE SHAPING SERVICE (#126), and the split is along the eager /
 * lazy line rather than along a feature line. Two cards use these four
 * members, and they live on opposite sides of the dynamic boundary:
 *
 *  - Settings › Input shaping (`cards/SettingsCards.tsx`) is deliberately
 *    EAGER — it is small and lives on a screen the operator uses constantly;
 *  - the Shaping Lab's Capture card is behind `import()` with the rest of the
 *    Lab.
 *
 * While these four hung off the Lab's service, the eager card reaching for a
 * sample rate pulled the whole Lab — 23 modules, 21,635 B — onto the critical
 * path of every cold load. They are their own registry entry now, so the eager
 * card reaches `ctx.service("accel")` and nothing else, and the Lab reaches the
 * SAME instance through the same pool rather than building a second one.
 *
 * ONE instance per screen, like every service: `createServicePool` memoizes on
 * first access, so the Capture card and the Settings card on one screen cannot
 * see two different ideas of what the sensor reported.
 *
 * Nothing here decides anything. `M955 P<addr>` REPORTS; the board is the
 * authority on what it actually selected and this asks it.
 *
 * IN compose/ AND NOT shaping/, deliberately. `test/shaping-motion-fence.test.ts`
 * keeps `sendCode(` inside `procedure.ts` for everything under `src/shaping/`,
 * because that screen moves the carriage for its own reasons. These two codes
 * are M955 — they configure a sensor and move nothing — and they lived in
 * `compose/services.ts`, outside that zone, before this split. Putting the file
 * here keeps that exactly as it was; putting it in `src/shaping/` and adding an
 * allowlist entry would widen a motion fence to relocate code, which is a worse
 * trade than a file living beside the other services.
 */
import { createEffect, createSignal } from "solid-js";
import { createStore } from "solid-js/store";
import { cmd } from "../control/commands.ts";
import { type AccelResolution, type AccelTarget, resolveAccel } from "../shaping/accelPresence.ts";
import { type AccelReport, parseAccelReport } from "../shaping/accelReport.ts";
import type { ServiceBaseCtx } from "./services.ts";

/**
 * What the tool's stored accelerometer setting means on the connected machine:
 * an address in the form its firmware takes, or the reason there is none.
 *
 * `resolveAccel` and not a cast: the overlay is untrusted text, the same text
 * means a different address on RRF 3.6 and 3.7, and the address type has
 * exactly one producer (shaping/accelPresence.ts) so that a capture cannot be
 * aimed at a board nobody chose or spelled for a firmware that is not there.
 *
 * A free function over the config and the object model rather than a member,
 * because the Lab's own gate needs the same answer and a second `resolveAccel`
 * call at that call site would be the tripwire: one resolution, two readers.
 *
 * Reads the object model, so inside a memo or an effect it re-runs when the
 * board's firmware version or its accelerometers change — which is what lets a
 * setting that could not resolve before the first sync resolve after it.
 */
export const accelResolutionFor = (base: ServiceBaseCtx, n: number): AccelResolution =>
	resolveAccel(base.om.om, base.config.config.shaping.accelByTool[n]);

export function createAccelService(base: ServiceBaseCtx) {
	/** What the accelerometer reported last time it was asked, per tool. */
	const [accelReports, setAccelReports] = createStore<Record<number, AccelReport>>({});
	const accelReportFor = (n: number): AccelReport | null => accelReports[n] ?? null;

	const accelResolution = (n: number): AccelResolution => accelResolutionFor(base, n);
	/** The tool's accelerometer as M955/M956 address it here, or null when its
	 *  setting does not resolve; `accelResolution` says why. Deliberately NOT
	 *  narrowed by `present`: on 3.6 an address the model shows no sensor at is
	 *  still asked, and the board's own reply is what the card shows. */
	const accelFor = (n: number): AccelTarget | null => {
		const r = accelResolution(n);
		return r.ok ? r.accel : null;
	};

	/**
	 * Ask an accelerometer what rate and resolution it is running.
	 *
	 * `M955` with P alone REPORTS, on both firmware lines. It is the one way of
	 * asking that works on both: 3.6's object model does not carry the rate at
	 * all — `boards[n].accelerometer` is orientation, points and runs and
	 * nothing else.
	 */
	const readAccel = async (n: number): Promise<void> => {
		const addr = accelFor(n);
		if (addr === null) return;
		try {
			setAccelReports(n, parseAccelReport(await base.connector.sendCode(cmd.accelConfig(addr))));
		} catch (err) {
			setAccelReports(n, { known: false, raw: err instanceof Error ? err.message : String(err) });
		}
	};

	/**
	 * Set the rate and resolution, then ASK what was actually selected.
	 *
	 * The read-back is not a nicety, it is the only truthful answer. RRF
	 * adjusts the resolution to be no greater than R and then picks "a value
	 * supported at that resolution that is close to" S — so what the operator
	 * typed and what the sensor is doing are routinely different numbers. An
	 * LIS3DH asked for 5376 at 10-bit does not get it.
	 *
	 * Which is also why nothing here predicts or validates the pair against a
	 * table of sensors. The board knows; this asks it.
	 */
	const setAccelRate = async (n: number, sampleRateHz: number, bits: number): Promise<void> => {
		const addr = accelFor(n);
		if (addr === null) return;
		try {
			await base.connector.sendCode(cmd.accelRate(addr, sampleRateHz, bits));
		} catch (err) {
			setAccelReports(n, { known: false, raw: err instanceof Error ? err.message : String(err) });
			return;
		}
		await readAccel(n);
	};

	/**
	 * Ask every configured tool's accelerometer its rate, once per connection.
	 *
	 * WHEN to ask is decided here and by nothing a screen does. A screen says
	 * only that it wants the reports (`wantReports`, which can be said any
	 * number of times and means the same as saying it once); from then on a
	 * read goes out when a tool's address is one this connection has not been
	 * asked about, and for no other reason. The inputs are the connection, the
	 * settings and the object model — not which tool a screen is showing and
	 * not whether a card was mounted.
	 *
	 * @invariant accel-reports-are-asked-by-the-service-not-by-a-mount
	 * @rung 6  choke-point — the Lab has one route to a report, `wantReports`,
	 *          and it carries no tool and returns nothing: the only thing it
	 *          can do is flip `wanted` from false to true, once. The reads are
	 *          sent by the one effect below, keyed on `asked` (tool → the code
	 *          it was asked with, cleared when the connection drops), so the
	 *          same question is never sent twice on a connection — a read
	 *          still in flight included. test/shaping-reset-review.test.ts
	 *          drives it; the same file scans cards/ShapingCards.tsx for a
	 *          `readAccel(` call, which is the route this replaced
	 * @why the Capture card used to ask from an effect on the screen's tool,
	 *      guarded by "no report yet". RESET puts the tool back to T0 and
	 *      mounts the card again, so that effect could send M955 — and RESET
	 *      sends nothing (shaping/screenReset.ts `reset-sends-nothing`). Found
	 *      in review of #278
	 * @debt `readAccel` is still a member, because Settings has a Read button
	 *       that is the operator's own request. A Lab card could call it from
	 *       an effect again; only the scan stops that — a new bypass route,
	 *       which is what rung 6 fails to. Promote to 7 by giving the Lab a
	 *       narrower view of this service that has no `readAccel` to name
	 */
	const [wanted, setWanted] = createSignal(false);
	const asked = new Map<number, string>();
	createEffect(() => {
		if (!base.connected()) {
			// A new connection may be a different board.
			asked.clear();
			return;
		}
		if (!wanted()) return;
		const due: number[] = [];
		for (const key of Object.keys(base.config.config.shaping.accelByTool)) {
			const n = Number(key);
			const addr = accelFor(n);
			if (addr === null) continue;
			const question = cmd.accelConfig(addr);
			if (asked.get(n) === question) continue;
			asked.set(n, question);
			due.push(n);
		}
		if (due.length === 0) return;
		// Sequential: RRF's embedded server tolerates very few concurrent
		// requests, and this is a background read behind the live poll.
		void (async () => {
			for (const n of due) await readAccel(n);
		})();
	});
	const wantReports = (): void => {
		setWanted(true);
	};

	return { accelFor, accelResolution, accelReportFor, readAccel, setAccelRate, wantReports };
}
