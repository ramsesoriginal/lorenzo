// Find in work, a place of the work's page (RFC 0058 M15, ADR 0536): one box, every text of the work
// searched at once, footnotes included, the hits listed with their words around them. Replace all
// is one step of the page's history (ADR 0540); the database keeps the version from before.

import { type FindOptions, findHits, type Hit, replaceIn, type WorkText } from './find-in-work';
import type { TextChange } from './work-texts';

export type FindHooks = {
  work: string;
  /** Every text of the work, the part on the page as it is now. */
  texts(): Promise<WorkText[]>;
  /** The name of a part, as the outline shows it. */
  name(entry: string): string;
  /** Leave the place and open `hit` with its words selected. */
  open(hit: Hit): void;
  /** Replace, as one step; answers what was written, or throws in words. */
  replace(changes: TextChange[], title: string): Promise<void>;
  tell(kind: 'ok' | 'error', title: string): void;
  /** The key that undoes, as this computer writes it. */
  undoKeys: string;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const check = (label: string, key: string) => {
  const box = el('input');
  box.type = 'checkbox';
  box.dataset.fk = key;
  const wrap = el('label', '', 'row find-option');
  wrap.append(box, document.createTextNode(` ${label}`));
  return { box, wrap };
};

export async function findPlace(
  host: HTMLElement,
  hooks: FindHooks,
  start: { query?: string; replace?: boolean } = {},
) {
  const place = el('div', '', 'work-place stack');
  const title = el('h1', `Find in “${hooks.name(hooks.work)}”`);
  title.tabIndex = -1;
  title.dataset.placeTitle = '';
  const intro = el(
    'p',
    `Every part at once, footnotes included. Replace all is one step: ${hooks.undoKeys} undoes it, and the version from before each change is kept in History.`,
    'caption',
  );
  const form = el('form', '', 'row find-box');
  form.setAttribute('role', 'search');
  const query = el('input', '', 'text-input');
  query.type = 'search';
  query.setAttribute('aria-label', 'Find');
  query.dataset.fk = 'find-query';
  query.value = start.query ?? '';
  const replacement = el('input', '', 'text-input');
  replacement.setAttribute('aria-label', 'Replace with');
  replacement.placeholder = 'Replace with';
  replacement.dataset.fk = 'find-replacement';
  const replaceAll = el('button', 'Replace all', 'btn btn-secondary');
  replaceAll.type = 'button';
  replaceAll.dataset.fk = 'find-replace';
  form.append(query, replacement, replaceAll);
  // Match case and whole words, and patterns, under More options (RFC 0058 M15).
  const options = el('details', '', 'find-options');
  options.append(el('summary', 'More options'));
  const matchCase = check('Match case', 'find-case');
  const wholeWords = check('Whole words', 'find-words');
  const pattern = check('Use a pattern (regular expression)', 'find-pattern');
  const row = el('div', '', 'row');
  row.append(matchCase.wrap, wholeWords.wrap, pattern.wrap);
  options.append(row);
  const results = el('div', '', 'find-hits stack-tight');
  results.setAttribute('aria-live', 'polite');
  place.append(title, intro, form, options, results);
  host.replaceChildren(place);

  let texts: WorkText[] = [];
  let hits: Hit[] = [];
  const flags = (): FindOptions => ({
    matchCase: matchCase.box.checked,
    wholeWords: wholeWords.box.checked,
    pattern: pattern.box.checked,
  });

  const draw = () => {
    const q = query.value;
    results.replaceChildren();
    if (!q) {
      hits = [];
      results.append(el('p', 'Type a word or a name.', 'caption'));
      return;
    }
    try {
      hits = findHits(texts, q, flags());
    } catch (error) {
      hits = [];
      results.append(el('p', error instanceof Error ? error.message : String(error), 'caption'));
      return;
    }
    if (!hits.length) {
      results.append(el('p', `“${q}” is not in this work.`, 'caption'));
      return;
    }
    results.append(
      el(
        'p',
        `${hits.length} ${hits.length === 1 ? 'place' : 'places'}. Enter opens the first.`,
        'caption',
      ),
    );
    const list = el('ul', '', 'find-list');
    for (const [k, hit] of hits.entries()) {
      const item = el('li');
      const open = el('button', '', 'find-hit');
      open.type = 'button';
      open.dataset.fk = `find-hit-${k}`;
      const where = el(
        'span',
        `${hooks.name(hit.entry)}${hit.footnote ? ', in a footnote' : ''}`,
        'find-where',
      );
      const words = el('span', '', 'find-words');
      words.append(hit.before, el('mark', hit.match), hit.after);
      open.append(where, words);
      open.addEventListener('click', () => hooks.open(hit));
      item.append(open);
      list.append(item);
    }
    results.append(list);
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 120);
  };
  query.addEventListener('input', soon);
  for (const box of [matchCase.box, wholeWords.box, pattern.box])
    box.addEventListener('change', draw);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    draw();
    const first = hits[0];
    if (first) hooks.open(first);
  });
  replacement.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    replaceAll.click();
  });

  replaceAll.addEventListener('click', () => {
    void (async () => {
      clearTimeout(timer);
      const q = query.value;
      replaceAll.disabled = true;
      try {
        // Read again, so that what is replaced is what is there now.
        texts = await hooks.texts();
        draw();
        if (!hits.length) {
          hooks.tell('ok', 'Nothing to replace');
          return;
        }
        const count = hits.length;
        const touched = new Set(hits.map((h) => h.payload));
        const changes = texts.flatMap((t) => {
          if (!touched.has(t.payload)) return [];
          const to = replaceIn(t.content, q, replacement.value, flags());
          return to === t.content
            ? []
            : [{ entry: t.entry, payload: t.payload, from: t.content, to }];
        });
        await hooks.replace(changes, `Replaced “${q}” ${count} ${count === 1 ? 'time' : 'times'}`);
        texts = await hooks.texts();
        draw();
      } catch (error) {
        hooks.tell('error', error instanceof Error ? error.message : 'Nothing was replaced.');
      } finally {
        replaceAll.disabled = false;
      }
    })();
  });

  try {
    texts = await hooks.texts();
  } catch (error) {
    results.textContent = error instanceof Error ? error.message : 'The texts could not be read.';
    return;
  }
  draw();
  (start.replace ? replacement : query).focus();
  (start.replace ? replacement : query).select();
}
