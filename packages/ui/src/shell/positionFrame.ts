/**
 * Whether the Position card shows user or machine coordinates (#228). Global
 * across every Position card instance and persisted across reloads.
 *
 * localStorage, not the config overlay, for the reason shell/speedFlowMode.ts
 * gives: this is how one browser likes to read the card, not something the
 * machine is configured with, and it must not mark the config unsaved.
 */

import { createSignal } from "solid-js";
import { POSITION_FRAMES, type PositionFrame } from "../om/position.ts";

/** Gabe, 2026-12-05 (#226): the card shows user coordinates. */
export const DEFAULT_POSITION_FRAME: PositionFrame = "user";

export const POSITION_FRAME_STORAGE_KEY = "dwc-ng.position-frame";

/** Tolerant parse: anything that is not a frame yields the default, never a throw. */
export function parsePositionFrame(raw: string | null): PositionFrame {
	return raw !== null && Object.hasOwn(POSITION_FRAMES, raw) ? (raw as PositionFrame) : DEFAULT_POSITION_FRAME;
}

function loadStored(): PositionFrame {
	if (typeof localStorage === "undefined") return DEFAULT_POSITION_FRAME;
	try {
		return parsePositionFrame(localStorage.getItem(POSITION_FRAME_STORAGE_KEY));
	} catch {
		return DEFAULT_POSITION_FRAME;
	}
}

function writeStored(frame: PositionFrame): void {
	if (typeof localStorage === "undefined") return;
	try {
		localStorage.setItem(POSITION_FRAME_STORAGE_KEY, frame);
	} catch {
		// Private mode / quota exceeded: the choice just won't survive a reload.
	}
}

const [positionFrame, setPositionFrameSignal] = createSignal<PositionFrame>(loadStored());
export { positionFrame };

export function togglePositionFrame(): void {
	const next = POSITION_FRAMES[positionFrame()].next;
	setPositionFrameSignal(next);
	writeStored(next);
}
