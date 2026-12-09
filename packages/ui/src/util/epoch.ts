/**
 * Epochs and leases: a write that was started before a reset lands nowhere.
 *
 * The problem this is for. A screen starts work it cannot take back — a request
 * on the wire, a job in a worker — and writes its state when that work ends.
 * If the operator resets the screen in between, the old work still ends, and
 * its write arrives over the state they reset to. Cancelling the work is not
 * available, so the write is what has to be stopped.
 *
 * The mechanism. An `Epoch` counts generations. A `Lease` is taken from it and
 * is live only while its generation is the current one. State that must not be
 * written late is held in a `leasedSignal`, whose setter TAKES a lease and does
 * nothing when the lease is no longer live. Advancing the epoch therefore
 * silences every writer that started before the advance, in one statement, and
 * no writer has to know that a reset exists.
 *
 * A child epoch (`child()`) is superseded by its own advances and by its
 * parent's. That is the shape "a newer run supersedes the last run, and a
 * reset supersedes everything" needs: runs are a child of the screen.
 *
 * Generic on purpose: nothing here knows what a screen, a run or a machine is.
 */
import { type Accessor, batch, createSignal, type Setter } from "solid-js";

/** Thrown by `Lease.hold` when the lease was superseded while the work ran. */
export class Superseded extends Error {
	constructor() {
		super("superseded");
		this.name = "Superseded";
	}
}

let mint: (alive: () => boolean) => Lease;

/**
 * The right to write, for as long as nothing has superseded it.
 *
 * Only an `Epoch` makes one: the constructor is private, and `mint` is handed
 * out of the class body to this module alone.
 */
export class Lease {
	readonly #alive: () => boolean;

	private constructor(alive: () => boolean) {
		this.#alive = alive;
	}

	/** False from the moment its epoch, or a parent of it, advanced. */
	get live(): boolean {
		return this.#alive();
	}

	/** Do `write` if this lease is still live. Says whether it was done. */
	write(write: () => void): boolean {
		if (!this.#alive()) return false;
		write();
		return true;
	}

	/**
	 * Wait for `work`, then go on ONLY if this lease is still live.
	 *
	 * A flow that awaits through this stops at the first step that ends after
	 * it was superseded, so it starts nothing further. A failure of `work`
	 * itself is reported as `Superseded` too when the lease is gone: a failure
	 * nobody is waiting for is not a failure to report.
	 */
	async hold<T>(work: PromiseLike<T> | T): Promise<T> {
		let value: T;
		try {
			value = await work;
		} catch (err) {
			if (!this.#alive()) throw new Superseded();
			throw err;
		}
		if (!this.#alive()) throw new Superseded();
		return value;
	}

	static {
		mint = (alive: () => boolean): Lease => new Lease(alive);
	}
}

export class Epoch {
	#generation = 0;
	readonly #parent: Epoch | null;

	constructor(parent: Epoch | null = null) {
		this.#parent = parent;
	}

	/** A lease on the generation that is current now. */
	lease(): Lease {
		const taken = this.#generation;
		const outer = this.#parent === null ? null : this.#parent.lease();
		return mint(() => taken === this.#generation && (outer === null || outer.live));
	}

	/**
	 * Supersede every lease taken so far — this epoch's and its children's —
	 * and return a lease on the new generation.
	 */
	advance(): Lease {
		this.#generation += 1;
		return this.lease();
	}

	/** An epoch that this one's advances also supersede. */
	child(): Epoch {
		return new Epoch(this);
	}

	/**
	 * Run an asynchronous flow under one lease, taken now.
	 *
	 * The returned promise never rejects with `Superseded`: a flow that was
	 * superseded has simply ended, with nothing written.
	 */
	async task(flow: (lease: Lease) => Promise<void>): Promise<void> {
		try {
			await flow(this.lease());
		} catch (err) {
			if (!(err instanceof Superseded)) throw err;
		}
	}

	/**
	 * Run a flow that CHANGES something it cannot change back — a command on a
	 * machine, a file on a card — under one lease, taken now.
	 *
	 * Four parts, and the order between them is written here and nowhere else:
	 *
	 *  - `prepare` is everything before the change. It is held on the lease: if
	 *    the flow is superseded while it runs, the flow ends there and nothing
	 *    has been changed.
	 *  - `effect` makes the change, and `record` writes down that it was made.
	 *    Neither is given the lease, so neither has anything to stop on: once
	 *    `prepare` is through, both run to the end whatever is superseded
	 *    meanwhile. A change that was made is always recorded.
	 *  - `screen` says how it went, and gets the lease back — so what it writes
	 *    reaches nothing if the flow was superseded.
	 *
	 * A failure in `prepare`, `effect` or `record` is not thrown: it is handed
	 * to `screen`, which is where a flow reports. The promise never rejects.
	 *
	 * A failed outcome says whether the change was MADE (`changed`): true when
	 * `effect` finished and it was `record` that failed. That is the one case
	 * a flow may have to report past its own lease — something is different
	 * out there and the record of it is not where it belongs.
	 */
	async commit<P, E>(flow: {
		readonly prepare: (lease: Lease) => P | Promise<P>;
		readonly effect: (prepared: P) => Promise<E>;
		readonly record?: (effect: E, prepared: P) => Promise<void>;
		readonly screen: (lease: Lease, outcome: CommitOutcome<E>) => void;
	}): Promise<void> {
		const lease = this.lease();
		let outcome: CommitOutcome<E>;
		let changed = false;
		try {
			let prepared: P;
			try {
				prepared = await lease.hold(flow.prepare(lease));
			} catch (err) {
				if (err instanceof Superseded) return;
				throw err;
			}
			const effect = await flow.effect(prepared);
			changed = true;
			await flow.record?.(effect, prepared);
			outcome = { ok: true, effect };
		} catch (error) {
			outcome = { ok: false, error, changed };
		}
		flow.screen(lease, outcome);
	}
}

/** How a `commit` went: the effect's result, or what failed on the way. */
export type CommitOutcome<E> =
	| { readonly ok: true; readonly effect: E }
	| {
		readonly ok: false;
		readonly error: unknown;
		/** True when the effect was made and only its record failed. */
		readonly changed: boolean;
	};

/** A setter that needs a lease, and writes nothing through a dead one. */
export type LeasedSetter<T> = (lease: Lease, value: T) => boolean;

/**
 * A signal that can only be written through a lease.
 *
 * The plain setter is not returned and not kept anywhere else, so there is no
 * way to write this state without saying which generation the write belongs to.
 */
export function leasedSignal<T>(initial: T): readonly [Accessor<T>, LeasedSetter<T>] {
	const [value, setValue] = createSignal<T>(initial);
	return [value, (lease, next) => lease.write(() => { setValue(() => next); })];
}

/**
 * One session of a screen: the state that a restart puts back to how it began.
 *
 * The problem this is for. "Reset" written as a list of setters is a list
 * somebody has to keep: the signal added next month is not on it, and the
 * reset leaves it standing. So the list is not written. A signal that belongs
 * to the session is MADE by the session, which remembers what it started as,
 * and `restart` puts every one of them back in one statement.
 *
 * `restart` also advances the session's epoch first, so the two halves of a
 * reset cannot come apart: work started before it is superseded, and then the
 * state is restored — never restored and then written over by a late answer.
 *
 * Three ways to hold state, and each says what a restart does to it:
 *
 *  - `signal` — restored to its initial value. Leased, like `leasedSignal`.
 *  - `held`   — state that is not a signal (a cache, a flag): the session is
 *               given the statement that empties it.
 *  - `kept`   — outlives a restart, on purpose. A plain signal; the name is
 *               the declaration.
 *
 * Generic on purpose: nothing here knows what a screen is.
 */
export class Session {
	readonly epoch = new Epoch();
	readonly #restore: Array<() => void> = [];
	readonly #generation: Accessor<number>;
	readonly #setGeneration: Setter<number>;

	constructor() {
		[this.#generation, this.#setGeneration] = createSignal(1);
	}

	/**
	 * Which session this is: 1, then one more per restart. Never zero, so it
	 * can key a mount (`<Show when={...} keyed>`) — a new value is a new mount.
	 */
	get generation(): Accessor<number> {
		return this.#generation;
	}

	/** A leased signal that every restart returns to `initial`. */
	signal<T>(initial: T): readonly [Accessor<T>, LeasedSetter<T>] {
		const [value, setValue] = createSignal<T>(initial);
		this.#restore.push(() => { setValue(() => initial); });
		return [value, (lease, next) => lease.write(() => { setValue(() => next); })];
	}

	/** State that is not a signal: `restore` is what empties it. */
	held(restore: () => void): void {
		this.#restore.push(restore);
	}

	/** A plain signal that a restart does NOT touch. */
	kept<T>(initial: T): readonly [Accessor<T>, Setter<T>] {
		return createSignal<T>(initial);
	}

	/**
	 * Supersede everything in flight, then put every `signal` and `held` back.
	 * One batch: nothing renders a half-restored session.
	 */
	restart(): void {
		this.epoch.advance();
		batch(() => {
			for (const restore of this.#restore) restore();
			this.#setGeneration(n => n + 1);
		});
	}
}
