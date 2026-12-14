// Reads of the same thing share one request (ADR 0536), and what was read is kept while the page is
// open, in memory only (ADR 0556, under ADR 0325's rule: it is never authorization, and the API
// decides every read and write).
//
// - A read asked again within a moment gets a copy of the answer, or of the request under way.
// - A write marks everything kept as stale, and forgets what it names outright: a key of its
//   address, an answer that mentions one, and every key of the entries those answers are.
// - A stale answer is read again before it is given, except in the moment after `instantly()`,
//   when a part being opened is drawn from what is kept and each answer is read again behind it.
//   A changed answer is said to `onRefreshed`, so that the page can draw the part again.

const KEEP_MS = 2000;
const INSTANT_MS = 1500;
const MOST = 400;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

type Shown = { answer: Promise<unknown>; text: string };
type Kept = {
  answer: Promise<unknown>;
  /** The answer as text, once it came: what a later answer is compared with. */
  text?: string;
  /** When it came; until then it is under way. */
  at?: number;
  /** Written since it was asked for. */
  stale: boolean;
  born: number;
  /** The answer before, while this one is under way: what a part opened again is drawn from. */
  last?: Shown;
  /** What was drawn from `last`, or from this answer when it was stale: said when it differs. */
  drawn?: string;
};

const kept = new Map<string, Kept>();
const listeners = new Set<(key: string) => void>();
/** Counts writes: a read asked for before one is stale once answered. */
let generation = 0;
/** Counts forgetting everything: nothing asked for before it is kept. */
let epoch = 0;
let instantUntil = 0;

const copy = <T>(answer: Promise<unknown>) =>
  (answer as Promise<T>).then((value) => structuredClone(value));

/** The id a key is kept under: its last part, after the kind and the library. */
const idOf = (key: string) => key.split(':').at(-1) ?? key;

const tell = (key: string) => {
  for (const listener of listeners) listener(key);
};

function trim() {
  for (const key of kept.keys()) {
    if (kept.size <= MOST) return;
    kept.delete(key);
  }
}

/** What `entry` can draw a part from at once: its answer, or the one before it. */
const shownOf = (entry: Kept): Shown | undefined =>
  entry.at !== undefined ? { answer: entry.answer, text: entry.text as string } : entry.last;

function ask(key: string, read: () => Promise<unknown>): Kept {
  const before = kept.get(key);
  const entry: Kept = {
    answer: read(),
    stale: false,
    born: generation,
    last: before && shownOf(before),
  };
  const asked = epoch;
  kept.set(key, entry);
  entry.answer.then(
    (value) => {
      if (kept.get(key) !== entry || asked !== epoch) return;
      entry.at = Date.now();
      entry.text = JSON.stringify(value);
      entry.stale = entry.born !== generation;
      entry.last = undefined;
      trim();
      if (entry.drawn !== undefined && entry.drawn !== entry.text) tell(key);
    },
    (error: unknown) => {
      if (kept.get(key) !== entry || asked !== epoch) return;
      // Refused now: it is forgotten, and a part drawn from it is drawn again to say so. A read
      // that only failed to arrive leaves the answer before, to draw from, stale.
      const status = (error as { status?: number } | null)?.status;
      if ([401, 403, 404].includes(status ?? 0) || !entry.last) {
        kept.delete(key);
        if (entry.drawn !== undefined) tell(key);
      } else
        kept.set(key, {
          answer: entry.last.answer,
          text: entry.last.text,
          at: Date.now(),
          stale: true,
          born: entry.born,
        });
    },
  );
  return entry;
}

/** The answer of `read`, shared with a read of the same `key` under way or just answered. */
export function sharedRead<T>(key: string, read: () => Promise<T>): Promise<T> {
  const entry = kept.get(key);
  const now = Date.now();
  if (entry) {
    const fresh =
      entry.at === undefined ? entry.born === generation : !entry.stale && now - entry.at < KEEP_MS;
    const instant = now < instantUntil;
    if (fresh && !(instant && entry.at === undefined && entry.last)) return copy(entry.answer);
    const shown = instant ? shownOf(entry) : undefined;
    if (shown) {
      // Drawn from what is kept at once, and read again behind it.
      const behind = entry.at === undefined && entry.born === generation ? entry : ask(key, read);
      behind.drawn ??= shown.text;
      return copy(shown.answer);
    }
  }
  return copy(ask(key, read).answer);
}

/** For the next moment, a part being opened is drawn from what is kept, whatever its age, and each
 * answer is read again behind it. */
export function instantly() {
  instantUntil = Date.now() + INSTANT_MS;
}

/** From now on every read is fresh again: the page draws what it just changed. */
export function freshly() {
  instantUntil = 0;
}

/** Keep `value` as the answer of `key`, as a write just answered it. */
export function keep(key: string, value: unknown) {
  kept.set(key, {
    answer: Promise.resolve(structuredClone(value)),
    text: JSON.stringify(value),
    at: Date.now(),
    stale: false,
    born: generation,
  });
  trim();
}

/** Something was written to `url`: everything kept is stale, and what it names is forgotten. */
export function wrote(url?: string) {
  generation++;
  instantUntil = 0;
  const segments = url ? new URL(url, 'http://x').pathname.split('/') : [];
  // The library's own id names every key of it: it says nothing of what was written.
  const library = segments[segments.indexOf('tenants') + 1];
  const named = new Set(
    segments.flatMap((part) => (part !== library ? (part.match(ID) ?? []) : [])),
  );
  const gone = new Set<string>();
  for (const [key, entry] of kept) {
    entry.stale = true;
    for (const id of named)
      if (key.includes(id) || entry.text?.includes(id)) {
        gone.add(idOf(key));
        break;
      }
  }
  for (const key of [...kept.keys()]) if (gone.has(idOf(key))) kept.delete(key);
}

/** Forget everything kept, and every read under way: a refusal, a sign-out, another library. */
export function forgetReads() {
  generation++;
  epoch++;
  instantUntil = 0;
  kept.clear();
}

/** Call `listener` with the key of each answer that changed when it was read again. */
export function onRefreshed(listener: (key: string) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
