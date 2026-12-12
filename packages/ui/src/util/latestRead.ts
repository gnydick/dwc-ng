/**
 * A copy of something that is read from elsewhere, one value per key, where
 * the copy is only ever the answer to the LATEST read of that key.
 *
 * Reads are asynchronous and answer in any order. `begin` is asked before a
 * read goes out and hands back the one function that can store its answer.
 * That function stops working the moment a later read of the same key begins,
 * or the key is forgotten. So an old answer cannot land over a newer one, and
 * cannot land in a slot that was emptied after the read went out.
 *
 * @invariant a-held-read-is-the-latest-read-begun
 * @rung 7  sole-constructor — the signal's setter is taken as an argument and
 *          is reachable from nothing this returns. A value is stored only
 *          through the function `begin` returns, and `forget` and
 *          `forgetAll` empty a slot and retire every read out for it in the
 *          same call: there is no way to empty one without retiring the
 *          other. A ticket is never issued twice, so emptying the table
 *          cannot make an old ticket current again.
 *          test/latest-read.test.ts
 * @why the Shaping screen kept its ticket table apart from the signal (#286).
 *      A disconnect emptied the signal and left the tickets standing, so a
 *      download from the old connection landed in the emptied slot
 * @limit the caller must pass a signal nobody else holds the setter of. A
 *        caller that keeps the setter has a second writer, and this cannot
 *        see it
 */
import type { Accessor, Setter } from "solid-js";

/** Stores a read's answer. `false`: the read was superseded, nothing stored. */
export type Land<V> = (value: V) => boolean;

export interface LatestRead<V> {
	/** The answer held for `key`, or `undefined` when none is. */
	get(key: number): V | undefined;
	/** A read of `key` is going out. Every earlier read of it is retired. */
	begin(key: number): Land<V>;
	/** Empty `key`'s slot and retire every read out for it. */
	forget(key: number): void;
	/** Empty every slot and retire every read. */
	forgetAll(): void;
}

export function latestRead<V>(signal: readonly [Accessor<Readonly<Record<number, V>>>, Setter<Readonly<Record<number, V>>>]): LatestRead<V> {
	const [held, setHeld] = signal;
	const current = new Map<number, number>();
	let issued = 0;
	return {
		get: key => held()[key],
		begin: key => {
			const ticket = ++issued;
			current.set(key, ticket);
			return value => {
				if (current.get(key) !== ticket) return false;
				setHeld(all => ({ ...all, [key]: value }));
				return true;
			};
		},
		forget: key => {
			current.delete(key);
			setHeld(all => {
				const { [key]: _gone, ...rest } = all;
				return rest;
			});
		},
		forgetAll: () => {
			current.clear();
			setHeld({});
		},
	};
}
