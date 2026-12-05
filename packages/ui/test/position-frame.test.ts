/**
 * The Position card's USER / MACH choice (#228).
 *
 * Gabe, 2026-12-05: "put a toggle on that card to switch between user and
 * machine". Global across every Position card, kept across a reload in
 * localStorage, USER unless the operator chose otherwise (#226).
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withLocalStorage } from "./helpers/localStorage.ts";
import {
	DEFAULT_POSITION_FRAME, POSITION_FRAME_STORAGE_KEY, parsePositionFrame, positionFrame, togglePositionFrame,
} from "../src/shell/positionFrame.ts";

test("the default frame is USER", () => {
	assert.equal(DEFAULT_POSITION_FRAME, "user");
});

test("the parse is tolerant — bad storage yields the default, never a throw", () => {
	assert.equal(parsePositionFrame("user"), "user");
	assert.equal(parsePositionFrame("machine"), "machine");
	assert.equal(parsePositionFrame(null), "user");
	assert.equal(parsePositionFrame(""), "user");
	assert.equal(parsePositionFrame("{]"), "user");
	assert.equal(parsePositionFrame("MACH"), "user");
	assert.equal(parsePositionFrame("toString"), "user", "an inherited key is not a frame");
});

test("with nothing stored the card starts in USER", () => {
	// This process has no localStorage at import time, which is the same
	// reading a first visit gets.
	assert.equal(positionFrame(), "user");
});

test("the toggle flips the frame and writes each choice to storage", () => {
	withLocalStorage(() => {
		assert.equal(localStorage.getItem(POSITION_FRAME_STORAGE_KEY), null, "positive control: the scratch store starts empty");

		togglePositionFrame();
		assert.equal(positionFrame(), "machine");
		assert.equal(localStorage.getItem(POSITION_FRAME_STORAGE_KEY), "machine");
		// What the next page load does with that stored text.
		assert.equal(parsePositionFrame(localStorage.getItem(POSITION_FRAME_STORAGE_KEY)), "machine");

		togglePositionFrame();
		assert.equal(positionFrame(), "user");
		assert.equal(localStorage.getItem(POSITION_FRAME_STORAGE_KEY), "user");
	});
});

test("storage that throws does not stop the toggle", () => {
	const g = globalThis as { localStorage?: unknown };
	const prior = g.localStorage;
	g.localStorage = {
		getItem: () => { throw new Error("denied"); },
		setItem: () => { throw new Error("quota"); },
	};
	try {
		const before = positionFrame();
		togglePositionFrame();
		assert.notEqual(positionFrame(), before);
		togglePositionFrame();
		assert.equal(positionFrame(), before);
	} finally {
		g.localStorage = prior;
	}
});
