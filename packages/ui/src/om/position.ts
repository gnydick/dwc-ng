import type { Axis } from "./types.ts";

/**
 * The number the Position card prints for one axis: the USER position — where
 * the selected tool is in the coordinates a G-code is written in — to two
 * decimals. An axis the board has no position for reads 0.00.
 *
 * Gabe, 2026-12-05 (#226): "the user coords are
 * move.axes[<axis number>].userPosition". The card has two layouts and both
 * print through here, so they cannot come to show different frames; the
 * parameter carries the user position ONLY, so the machine position is not
 * something this function could print by mistake.
 */
export function axisReading(axis: Pick<Axis, "userPosition">): string {
	return (axis.userPosition ?? 0).toFixed(2);
}
