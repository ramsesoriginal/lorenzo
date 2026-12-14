// What the shelf shows and remembers, apart from the page (ADR 0494, W1).
export type Kind = 'scene' | 'book' | 'chapter' | 'carrier' | 'biography';

/**
 * A work on the shelf: `kind` is the Writing kind its icon shows, `kinds` every kind it has (an
 * entry may be a Scene and a Chapter at once, RFC 0059), which the filters match on.
 */
export type Work = { id: string; name: string; kind: string; kinds?: string[]; edited?: string };

/** The Writing kinds, in the order the API lists an entry's kinds (ADR 0557). */
const WRITING_KINDS = ['book', 'carrier', 'chapter', 'scene_telling', 'scene'];

/** A shelf row for an entry: its first Writing kind for the icon, all its kinds for the filters. */
export function workOf(entry: {
  id: string;
  name: string;
  kinds: string[];
  updated_at?: string;
}): Work {
  return {
    id: entry.id,
    name: entry.name,
    kind: WRITING_KINDS.find((k) => entry.kinds.includes(k)) ?? 'scene',
    kinds: entry.kinds,
    ...(entry.updated_at ? { edited: entry.updated_at } : {}),
  };
}

export const FILTERS: { id: string; label: string; kinds: string[] }[] = [
  { id: 'all', label: 'All', kinds: [] },
  { id: 'book', label: 'Books', kinds: ['book'] },
  { id: 'chapter', label: 'Chapters', kinds: ['chapter'] },
  { id: 'scene', label: 'Scenes', kinds: ['scene', 'scene_telling'] },
  { id: 'carrier', label: 'Carriers', kinds: ['carrier'] },
  { id: 'biography', label: 'Biographies', kinds: ['biography'] },
];

/**
 * The other ways to start, beside "Write a book", each in plain words with one line (RFC 0058 Q1,
 * M20): a word like Scene or Carrier is shown only once the thing is in use.
 */
export const STARTS: { kind: Kind; label: string; line: string }[] = [
  { kind: 'scene', label: 'A single scene', line: 'A piece you can use in more than one place' },
  { kind: 'chapter', label: 'A chapter on its own', line: 'Place it in a book later' },
  {
    kind: 'carrier',
    label: 'An in-world document',
    line: 'A letter, a song, a sign: writing the characters can hold',
  },
  { kind: 'biography', label: 'A character’s account', line: 'What is known of one being' },
];

const LAST = 'lorenzo:writing:last';

/**
 * Where the person stopped: the part last opened (`entry`), and the work the shelf lists it under
 * (`work`, a Book for its Editions and Chapters) with the names to show, as they were then.
 */
export type Last = { tenant: string; entry: string; work?: string; name?: string; part?: string };

/** The part last opened in this browser, which the shelf offers to continue. */
export function rememberWork(last: Last) {
  try {
    localStorage.setItem(LAST, JSON.stringify(last));
  } catch {
    // Remembering is a convenience.
  }
}

export function lastWork(): Last | null {
  try {
    const value = JSON.parse(localStorage.getItem(LAST) ?? 'null');
    if (!value || typeof value.tenant !== 'string' || typeof value.entry !== 'string') return null;
    const text = (key: string) => (typeof value[key] === 'string' ? value[key] : undefined);
    return {
      tenant: value.tenant,
      entry: value.entry,
      work: text('work'),
      name: text('name'),
      part: text('part'),
    };
  } catch {
    return null;
  }
}

const FRESH = 'lorenzo:writing:fresh';

/** A work just made on the shelf: its page opens with the caret in its first text (Q1). */
export function markFresh(entry: string) {
  try {
    sessionStorage.setItem(FRESH, entry);
  } catch {
    // Without it, the page opens with focus on its title, as any other.
  }
}

/** Whether `entry` was just made, answered once. */
export function takeFresh(entry: string): boolean {
  try {
    const fresh = sessionStorage.getItem(FRESH) === entry;
    if (fresh) sessionStorage.removeItem(FRESH);
    return fresh;
  } catch {
    return false;
  }
}

/** What stays on the shelf for a filter and a search: by kind, then by the words in the name. */
export function shown(works: Work[], filter: string, query: string): Work[] {
  const kinds = FILTERS.find((f) => f.id === filter)?.kinds ?? [];
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  return works.filter(
    (w) =>
      (kinds.length === 0 || (w.kinds ?? [w.kind]).some((k) => kinds.includes(k))) &&
      words.every((word) => w.name.toLocaleLowerCase().includes(word)),
  );
}

export type Layout = 'source' | 'live';

const LAYOUT = 'lorenzo:writing:layout';

/**
 * How a text is shown for writing (ADR 0538, RFC 0058 Q2): formatted while typing, the default, or
 * its source with a preview tab, chosen with "Show the source". Split is cut; a stored "split"
 * opens formatted.
 */
export function savedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT) === 'source' ? 'source' : 'live';
  } catch {
    return 'live';
  }
}

export function rememberLayout(layout: Layout) {
  try {
    localStorage.setItem(LAYOUT, layout);
  } catch {
    // A convenience only.
  }
}

/**
 * Where markup shows in the Live layout's open paragraph (ADR 0538): only at the caret, or all of
 * it, as the paragraph's source.
 */
export type Markup = 'caret' | 'paragraph';

const MARKUP = 'lorenzo:writing:markup';

export function savedMarkup(): Markup {
  try {
    return localStorage.getItem(MARKUP) === 'paragraph' ? 'paragraph' : 'caret';
  } catch {
    return 'caret';
  }
}

export function rememberMarkup(markup: Markup) {
  try {
    localStorage.setItem(MARKUP, markup);
  } catch {
    // A convenience only.
  }
}

const BAR = 'lorenzo:writing:selection-bar';

/** Whether the formatting bar shows over a selection (ADR 0537); on unless turned off. */
export function savedBar(): boolean {
  try {
    return localStorage.getItem(BAR) !== 'off';
  } catch {
    return true;
  }
}

export function rememberBar(on: boolean) {
  try {
    localStorage.setItem(BAR, on ? 'on' : 'off');
  } catch {
    // A convenience only.
  }
}

/** The works the most recently changed first; those without a time keep their order, after. */
export function byRecent(works: Work[]): Work[] {
  return works
    .map((work, index) => ({ work, index }))
    .sort((a, b) => {
      const left = a.work.edited ? Date.parse(a.work.edited) : Number.NEGATIVE_INFINITY;
      const right = b.work.edited ? Date.parse(b.work.edited) : Number.NEGATIVE_INFINITY;
      return right - left || a.index - b.index;
    })
    .map(({ work }) => work);
}

/** When a work was last changed, in plain words: today, yesterday, days ago, or the date. */
export function editedWords(edited: string | undefined, now = new Date()): string {
  if (!edited) return '';
  const then = new Date(edited);
  if (Number.isNaN(then.getTime())) return '';
  const day = (d: Date) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
  const days = day(now) - day(then);
  if (days <= 0) return 'Edited today';
  if (days === 1) return 'Edited yesterday';
  if (days < 7) return `Edited ${days} days ago`;
  return `Edited ${then.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}
