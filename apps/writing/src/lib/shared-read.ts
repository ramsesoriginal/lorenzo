// Reads of the same thing share one request (ADR 0536). When the page redraws, the rail and the
// part ask for the same outlines and numbering at once, or one just after the other; the later
// asker gets a copy of the earlier answer, for a moment, instead of asking again. Any write
// forgets every kept answer, so the page never reads back its own change stale.

const KEEP_MS = 2000;

type Kept = { answer: Promise<unknown>; until: number };

const kept = new Map<string, Kept>();
let generation = 0;

/** The answer of `read`, shared with a read of the same `key` under way or just answered. */
export function sharedRead<T>(key: string, read: () => Promise<T>): Promise<T> {
  let entry = kept.get(key);
  if (!entry || entry.until < Date.now()) {
    const born = generation;
    const fresh: Kept = { answer: read(), until: Number.POSITIVE_INFINITY };
    kept.set(key, fresh);
    const settle = (keep: boolean) => {
      if (kept.get(key) !== fresh) return;
      if (keep && born === generation) fresh.until = Date.now() + KEEP_MS;
      else kept.delete(key);
    };
    fresh.answer.then(
      () => settle(true),
      () => settle(false),
    );
    entry = fresh;
  }
  // A copy for each reader, so that neither can change what the other holds.
  return (entry.answer as Promise<T>).then((value) => structuredClone(value));
}

/** Forget every kept answer: something was written. */
export function forgetReads() {
  generation++;
  kept.clear();
}
