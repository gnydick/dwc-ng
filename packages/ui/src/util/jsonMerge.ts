/**
 * "Apply my edits to their document" for plain JSON records.
 *
 * Three inputs, all the same shape:
 *  - `base`   — the document as both sides last agreed on it;
 *  - `ours`   — our copy now. Our EDITS are exactly the difference base → ours;
 *  - `theirs` — their copy now, which may hold keys we have never seen.
 *
 * The result is `theirs` with our edits applied, value by value:
 *  - a value we did not change (ours equals base) comes from theirs — present,
 *    changed or removed, whatever they now say;
 *  - a value we changed or added is written from ours;
 *  - a value we removed (in base, not in ours) is removed — unless they
 *    changed it since, in which case theirs is something we never saw and stays;
 *  - a key that is in neither base nor ours was never ours to touch: it is
 *    theirs exactly as written, whatever it holds.
 *
 * Plain objects are walked; everything else — arrays and `null` included — is
 * one value, compared with `jsonEqual` and replaced whole. An object our edits
 * leave with no keys is dropped rather than written as `{}`.
 *
 * Options, for a caller whose reader does not understand all of a document:
 *  - `oneValue(path)` — true for an object that is ONE value (a rectangle, a
 *    reference): never walked, so two sides can never be mixed inside it;
 *  - `understood` — `theirs` as the caller's reader understands it (same
 *    shape, minus what the reader dropped). Every DECISION compares against
 *    it; every value WRITTEN from their side is taken from `theirs` itself.
 *    That is what lets a field we cannot read ride through untouched without
 *    making a value we removed look "changed by them";
 *  - `oursUnderstood` — the same for `ours`, when our own copy can hold what
 *    the reader drops. With both given, and `base` passed in the reader's
 *    form too, every comparison is between values the SAME reader produced.
 *    A difference the reader cannot see is then not an edit: theirs stands.
 *
 * Generic on purpose: nothing here knows what the document is for. The config
 * save (config/saveDocument.ts) is its first caller.
 */
import { isPlainObject, safeEntries } from "@dwc-ng/connector";

type JsonRecord = Record<string, unknown>;

export interface ApplyEditsOptions {
	readonly understood?: JsonRecord;
	readonly oursUnderstood?: JsonRecord;
	readonly oneValue?: (path: readonly string[]) => boolean;
}

/** Marks "this key is not there", which JSON's own `null` cannot: `null` is a value. */
const ABSENT: unique symbol = Symbol("absent");
type Slot = unknown | typeof ABSENT;

/** Deep equality of two JSON values. Key order is ignored; array order is not. */
export function jsonEqual(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
		return a.every((item, i) => jsonEqual(item, b[i]));
	}
	if (!isPlainObject(a) || !isPlainObject(b)) return false;
	const left = safeEntries(a);
	if (left.length !== safeEntries(b).length) return false;
	return left.every(([key, value]) => Object.hasOwn(b, key) && jsonEqual(value, b[key]));
}

const slot = (record: JsonRecord, key: string): Slot => (Object.hasOwn(record, key) ? record[key] : ABSENT);
const walkable = (value: Slot): value is JsonRecord | typeof ABSENT => value === ABSENT || isPlainObject(value);
const asRecord = (value: Slot): JsonRecord => (isPlainObject(value) ? value : {});

type OneValue = (path: readonly string[]) => boolean;

/** One side of the merge: the value as it is, and as the reader understands it. */
interface Side { readonly raw: Slot; readonly read: Slot }
const child = (side: Side, key: string): Side => ({ raw: slot(asRecord(side.raw), key), read: slot(asRecord(side.read), key) });

function mergeSlot(base: Slot, ours: Side, theirs: Side, path: readonly string[], oneValue: OneValue): Slot {
	// Never ours: not something we held, not something we ever agreed on.
	if (ours.read === ABSENT && base === ABSENT) return theirs.raw;
	// Walk when there is an object on at least one side and nothing but
	// objects-or-absence on both: a missing side is an empty record there.
	if (!oneValue(path) && walkable(ours.raw) && walkable(theirs.raw)) {
		const merged = mergeRecords(asRecord(base), ours, theirs, path, oneValue);
		return safeEntries(merged).length > 0 ? merged : ABSENT;
	}
	if (jsonEqual(ours.read, base)) return theirs.raw;            // not our edit: theirs stands, as written
	if (ours.read !== ABSENT) return ours.raw;                    // we changed or added it
	return jsonEqual(theirs.read, base) ? ABSENT : theirs.raw;    // we removed it, unless they changed it since
}

function mergeRecords(base: JsonRecord, ours: Side, theirs: Side, path: readonly string[], oneValue: OneValue): JsonRecord {
	const out: JsonRecord = {};
	const keys = new Set([...safeEntries(asRecord(ours.raw)), ...safeEntries(asRecord(theirs.raw))].map(([key]) => key));
	for (const key of keys) {
		const merged = mergeSlot(slot(base, key), child(ours, key), child(theirs, key), [...path, key], oneValue);
		// Cloned so the result never shares an object with an input.
		if (merged !== ABSENT) out[key] = structuredClone(merged);
	}
	return out;
}

export function applyEdits(base: JsonRecord, ours: JsonRecord, theirs: JsonRecord, options: ApplyEditsOptions = {}): JsonRecord {
	return mergeRecords(
		base,
		{ raw: ours, read: options.oursUnderstood ?? ours },
		{ raw: theirs, read: options.understood ?? theirs },
		[],
		options.oneValue ?? (() => false),
	);
}
