// One undo history for the Writing page (ADR 0540): typing and structure, in the order they happened,
// for as long as the page is open. Every step checks that it still applies before it undoes anything,
// and refuses in words when it does not. Nothing here touches the page: the steps say what they do.

/** Thrown by a step that no longer applies: a later change depends on it. */
export class Refused extends Error {
  constructor() {
    super('Can’t undo this. It was changed since. The version from before is in History.');
  }
}

export type Step = {
  /** What the step did, as the page says it: “Text split”, “Typing”. */
  title: string;
  /** The part of the work it was made in, opened before it is undone or redone. */
  part: string;
  /**
   * A change to the outline, not to a text: it is undone even where the part has no text to write
   * on, as a joined Chapter's page has not.
   */
  outline?: boolean;
  /** Take it back; throws `Refused`, or an error in words, when it cannot. */
  undo(): Promise<void>;
  /** Do it again, where it can be: typing and the part's own blocks can, the server's operations not. */
  redo?(): Promise<void>;
};

/** A text of the page, as a typing step reads and writes it. */
export type TextAccess = {
  value(): string;
  /** Put `text` in, with the caret at `caret`. */
  set(text: string, caret: number): void;
};

/** A change to one text, as the page saw it. */
export type Typed = {
  part: string;
  payload: string;
  before: string;
  after: string;
  /** The text of the part's text `payload` where it is on the page now, or null. */
  text(): TextAccess | null;
};

type Typing = Step & {
  payload: string;
  before: string;
  after: string;
  last: number;
  open: boolean;
};

/** Where a change differs: the text taken out and the text put in. */
export function changeOf(before: string, after: string) {
  let start = 0;
  const most = Math.min(before.length, after.length);
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end])
    end++;
  return {
    at: start,
    removed: before.slice(start, before.length - end),
    inserted: after.slice(start, after.length - end),
  };
}

export function pageHistory(options: { pause?: number; now?: () => number } = {}) {
  const pause = options.pause ?? 900;
  const now = options.now ?? (() => Date.now());
  const done: Step[] = [];
  const undone: Step[] = [];
  let applying = false;
  /** The next change is its own step: formatting, made by a key or the bar. */
  let alone = false;

  const typing = (step: Step | undefined): Typing | null =>
    step && 'payload' in step ? (step as Typing) : null;

  /** End the run of typing, if one is open: a move elsewhere, or formatting. */
  const seal = () => {
    const last = typing(done.at(-1));
    if (last) last.open = false;
  };

  const push = (step: Step) => {
    seal();
    done.push(step);
    undone.length = 0;
    return step;
  };

  /** Set a text to `to`, if it still reads `from`; the caret goes where the change was. */
  const swap = (change: Typed, from: string, to: string) => {
    const text = change.text();
    if (!text || text.value() !== from) throw new Refused();
    const { at, inserted } = changeOf(from, to);
    text.set(to, at + inserted.length);
  };

  /**
   * A text changed. A run of typing in one text is one step until a pause, a new paragraph,
   * formatting, or a move elsewhere ends it.
   */
  const typed = (change: Typed) => {
    if (applying || change.before === change.after) return;
    const last = typing(done.at(-1));
    const { inserted } = changeOf(change.before, change.after);
    const time = now();
    const joins =
      !alone &&
      last?.open &&
      last.part === change.part &&
      last.payload === change.payload &&
      last.after === change.before &&
      time - last.last < pause;
    if (joins && last) {
      last.after = change.after;
      last.last = time;
    } else {
      const step: Typing = {
        title: 'Typing',
        part: change.part,
        payload: change.payload,
        before: change.before,
        after: change.after,
        last: time,
        open: !alone,
        undo: async () => swap(change, step.after, step.before),
        redo: async () => swap(change, step.before, step.after),
      };
      push(step);
    }
    alone = false;
    // A new paragraph ends the step it is typed in.
    const top = typing(done.at(-1));
    if (top && inserted.includes('\n')) top.open = false;
  };

  /** Run `work` without recording what it changes. */
  const quietly = async (work: () => Promise<void>) => {
    applying = true;
    try {
      await work();
    } finally {
      applying = false;
    }
  };

  return {
    /** Add a step of structure, made by the page or the rail. */
    push,
    typed,
    seal,
    /** The next change is a step of its own, ended at once: formatting. */
    alone: () => {
      seal();
      alone = true;
    },
    /** Whether a step is being applied, so that what it changes is not recorded again. */
    applying: () => applying,
    /** Make a change that is recorded as a step of its own, not as typing: a restore. */
    silent<T>(work: () => T): T {
      seal();
      applying = true;
      try {
        return work();
      } finally {
        applying = false;
      }
    },
    /** The step Undo would take back, and the one Redo would do again. */
    last: () => done.at(-1),
    next: () => undone.at(-1),
    /**
     * Undo `step`, the last one unless a message names its own. `around` runs it: the page opens its
     * part and puts focus back. A refusal keeps the step, so that nothing is silently skipped.
     */
    async undo(
      step = done.at(-1),
      around: (step: Step, run: () => Promise<void>) => Promise<void>,
    ) {
      if (!step || !done.includes(step)) return null;
      seal();
      await quietly(() => around(step, () => step.undo()));
      done.splice(done.indexOf(step), 1);
      // What cannot be done again ends what could be: a redo would land on a different page.
      if (step.redo) undone.push(step);
      else undone.length = 0;
      return step;
    },
    async redo(around: (step: Step, run: () => Promise<void>) => Promise<void>) {
      const step = undone.at(-1);
      const redo = step?.redo;
      if (!step || !redo) return null;
      await quietly(() => around(step, () => redo()));
      undone.pop();
      done.push(step);
      return step;
    },
  };
}

export type PageHistory = ReturnType<typeof pageHistory>;
