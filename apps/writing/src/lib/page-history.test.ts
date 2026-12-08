import { describe, expect, it } from 'vitest';
import { changeOf, pageHistory, Refused, type Step, type Typed } from './page-history';

/** A page of texts by id, and a clock the test moves. */
function page() {
  const texts = new Map<string, string>();
  let time = 0;
  const history = pageHistory({ now: () => time });
  const log: string[] = [];
  const around = async (step: Step, run: () => Promise<void>) => {
    log.push(`open ${step.part}`);
    await run();
  };
  /** Type `next` into the text `payload` of part `part`, `wait` ms after the last change. */
  const type = (payload: string, next: string, wait = 100, part = 'p1') => {
    time += wait;
    const change: Typed = {
      part,
      payload,
      before: texts.get(payload) ?? '',
      after: next,
      text: () =>
        texts.has(payload)
          ? {
              value: () => texts.get(payload) ?? '',
              set: (text) => {
                texts.set(payload, text);
                // What a step puts in is not typing: the page reports it, and it is not recorded.
                history.typed({ ...change, before: texts.get(payload) ?? '', after: text });
              },
            }
          : null,
    };
    texts.set(payload, next);
    history.typed(change);
  };
  return { texts, history, around, type, log, wait: (ms: number) => (time += ms) };
}

describe('changeOf', () => {
  it('finds what was taken out and put in', () => {
    expect(changeOf('a cat sat', 'a dog sat')).toEqual({ at: 2, removed: 'cat', inserted: 'dog' });
    expect(changeOf('aa', 'aaa')).toEqual({ at: 2, removed: '', inserted: 'a' });
    expect(changeOf('', '')).toEqual({ at: 0, removed: '', inserted: '' });
  });
});

describe('pageHistory', () => {
  it('groups typing in one text until a pause, and undoes it a step at a time', async () => {
    const { texts, history, around, type } = page();
    type('a', 'O');
    type('a', 'On');
    type('a', 'Onc');
    type('a', 'Once', 1000); // a pause ends the step
    type('a', 'Once ');
    expect(history.last()?.title).toBe('Typing');

    await history.undo(undefined, around);
    expect(texts.get('a')).toBe('Onc');
    await history.undo(undefined, around);
    expect(texts.get('a')).toBe('');
    expect(history.last()).toBeUndefined();

    await history.redo(around);
    await history.redo(around);
    expect(texts.get('a')).toBe('Once ');
    expect(history.next()).toBeUndefined();
  });

  it('ends a step at a new paragraph, at formatting, and on moving to another text', async () => {
    const { texts, history, around, type } = page();
    type('a', 'One.');
    type('a', 'One.\n\n'); // a new paragraph ends the step it is typed in
    type('a', 'One.\n\nTwo');
    history.alone(); // formatting is a step of its own
    type('a', 'One.\n\n**Two**');
    type('a', 'One.\n\n**Two** and');
    type('b', 'Else'); // another text
    history.seal(); // the caret moved
    type('b', 'Elsewhere');

    const undo = async () => {
      await history.undo(undefined, around);
      return [texts.get('a'), texts.get('b')];
    };
    expect(await undo()).toEqual(['One.\n\n**Two** and', 'Else']);
    expect(await undo()).toEqual(['One.\n\n**Two** and', '']);
    expect(await undo()).toEqual(['One.\n\n**Two**', '']);
    expect(await undo()).toEqual(['One.\n\nTwo', '']);
    expect(await undo()).toEqual(['One.\n\n', '']);
    expect(await undo()).toEqual(['', '']);
  });

  it('undoes typing and structure in strict order, opening the part each was made in', async () => {
    const { texts, history, around, type, log } = page();
    const moves: string[] = [];
    type('a', 'Draft');
    history.push({
      title: 'Moved to “Two”',
      part: 'p1',
      undo: async () => {
        moves.push('move back');
      },
    });
    type('c', 'In two', 100, 'p2');
    history.push({
      title: 'Text split',
      part: 'p2',
      undo: async () => {
        moves.push('join');
      },
    });

    expect(history.last()?.title).toBe('Text split');
    await history.undo(undefined, around);
    await history.undo(undefined, around);
    expect(texts.get('c')).toBe('');
    await history.undo(undefined, around);
    await history.undo(undefined, around);
    expect(texts.get('a')).toBe('');
    expect(moves).toEqual(['join', 'move back']);
    expect(log).toEqual(['open p2', 'open p2', 'open p1', 'open p1']);
    // A server operation cannot be done again, so nothing after it can be either.
    expect(history.next()?.title).toBe('Typing');
  });

  it('refuses a step a later change depends on, and keeps it', async () => {
    const { texts, history, around, type } = page();
    type('a', 'Once');
    texts.set('a', 'Changed elsewhere'); // as a restored version, outside the history
    await expect(history.undo(undefined, around)).rejects.toBeInstanceOf(Refused);
    expect(texts.get('a')).toBe('Changed elsewhere');
    expect(history.last()?.title).toBe('Typing');

    history.push({
      title: 'Text split',
      part: 'p1',
      undo: async () => {
        throw new Refused();
      },
    });
    await expect(history.undo(undefined, around)).rejects.toThrow('Can’t undo this.');
    expect(history.last()?.title).toBe('Text split');
  });

  it('undoes the step a message names, and that step only', async () => {
    const { texts, history, around, type } = page();
    let undone = false;
    const split = history.push({
      title: 'Text split',
      part: 'p1',
      undo: async () => {
        undone = true;
      },
    });
    type('a', 'After');
    await history.undo(split, around);
    expect(undone).toBe(true);
    expect(texts.get('a')).toBe('After');
    expect(history.last()?.title).toBe('Typing');
    // Already undone: the message's Undo does nothing more.
    expect(await history.undo(split, around)).toBeNull();
  });

  it('does not record what a step itself changes, and a new change clears Redo', async () => {
    const { history, around, type } = page();
    type('a', 'One');
    await history.undo(undefined, around);
    expect(history.last()).toBeUndefined();
    expect(history.next()?.title).toBe('Typing');
    type('a', 'Two');
    expect(history.next()).toBeUndefined();
  });
});
