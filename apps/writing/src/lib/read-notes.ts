// Read's notes (ADR 0536): each chapter ends with its notes, numbered through the chapter, and a
// note's number opens it in place, beside the words it belongs to. Each text is rendered on its
// own, so each starts its footnotes at 1; here they are gathered and numbered again.

/** Where each chapter starts: a part's heading, as Read draws one for each part below the work. */
const startsChapter = (element: Element) => element.tagName === 'H2';

/**
 * Move every text's footnotes to the end of its chapter, numbered from 1 in each chapter, with their
 * references and their ways back renumbered to match. Answers the notes taken out of each text, so
 * that what counts a text's words can still count its notes with it.
 */
export function gatherNotes(
  article: HTMLElement,
  /** Set apart the ids of one piece's notes from another's, on a page of several (ADR 0544). */
  key = '',
): Map<HTMLElement, HTMLElement[]> {
  const taken = new Map<HTMLElement, HTMLElement[]>();
  const chapters: Element[][] = [[]];
  for (const child of [...article.children]) {
    if (startsChapter(child)) chapters.push([]);
    chapters.at(-1)?.push(child);
  }
  for (const [c, chapter] of chapters.entries()) {
    const list = document.createElement('ol');
    let count = 0;
    for (const part of chapter) {
      const box = part.querySelector(':scope > .ls-footnotes');
      if (!(part instanceof HTMLElement) || !box) continue;
      const numbers = new Map<string, number>();
      const notes: HTMLElement[] = [];
      for (const item of box.querySelectorAll<HTMLElement>(':scope > ol > li[id^="ls-fn-"]')) {
        const local = item.id.slice('ls-fn-'.length);
        const n = ++count;
        numbers.set(local, n);
        item.id = `note-${key}${c}-${n}`;
        notes.push(item);
      }
      // The references, in the text and in its notes, and each note's way back to them.
      for (const link of part.querySelectorAll<HTMLAnchorElement>(
        'sup.ls-fnref > a[href^="#ls-fn-"]',
      )) {
        const n = numbers.get(link.hash.slice('#ls-fn-'.length));
        if (!n) continue;
        const again = link.id.match(/^ls-fnref-\d+-(\d+)$/)?.[1];
        link.href = `#note-${key}${c}-${n}`;
        link.id = again ? `ref-${key}${c}-${n}-${again}` : `ref-${key}${c}-${n}`;
        link.textContent = String(n);
        link.setAttribute('aria-label', `Note ${n}`);
      }
      for (const back of part.querySelectorAll<HTMLAnchorElement>(
        'a.ls-backref[href^="#ls-fnref-"]',
      )) {
        const n = numbers.get(back.hash.slice('#ls-fnref-'.length));
        if (!n) continue;
        back.href = `#ref-${key}${c}-${n}`;
        back.setAttribute('aria-label', `Back to note ${n} in the text`);
      }
      // An in-world document keeps its own notes, at its foot, as the page the characters hold
      // would (ADR 0553); the rest go to the chapter's end.
      for (const note of notes) {
        const held = part
          .querySelector(`.in-world sup.ls-fnref > a[href="#${CSS.escape(note.id)}"]`)
          ?.closest('.in-world');
        if (!held) {
          list.append(note);
          continue;
        }
        let own = held.querySelector<HTMLOListElement>(':scope > ol.in-world-notes');
        if (!own) {
          own = document.createElement('ol');
          own.className = 'in-world-notes';
          held.append(own);
        }
        // Numbered as in the chapter, which may have notes before and between them.
        (note as HTMLLIElement).value = Number(note.id.split('-').at(-1));
        own.append(note);
      }
      box.remove();
      // The notes an in-world document holds are in the text already, and counted with it.
      taken.set(
        part,
        notes.filter((note) => !note.closest('.in-world')),
      );
    }
    const last = chapter.at(-1);
    if (!list.children.length || !last) continue;
    const notes = document.createElement('section');
    notes.className = 'read-notes';
    const heading = document.createElement(c === 0 && !key ? 'h2' : 'h3');
    heading.textContent = 'Notes';
    notes.append(heading, list);
    last.after(notes);
  }
  return taken;
}

/** A note's words, without its way back, as inline content to put beside its reference. */
function inline(note: Element) {
  const words = document.createElement('span');
  const copy = note.cloneNode(true) as Element;
  for (const back of copy.querySelectorAll('.ls-backref')) back.remove();
  for (const [k, block] of [...copy.children].entries()) {
    if (k) words.append(' ');
    words.append(...block.childNodes);
  }
  for (const element of words.querySelectorAll('[id]')) element.removeAttribute('id');
  // The space the way back stood after.
  const end = words.lastChild;
  if (end?.nodeType === Node.TEXT_NODE) end.textContent = (end.textContent ?? '').trimEnd();
  return words;
}

/**
 * A note's number opens the note in place, after the reference, and closes it again; the note at
 * the end of the chapter stays where it is, for print and for a reader who follows the link.
 */
export function notesInPlace(article: HTMLElement) {
  article.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('sup.ls-fnref > a');
    if (!link || !article.contains(link)) return;
    const note = article.querySelector(`[id="${CSS.escape(link.hash.slice(1))}"]`);
    if (!note) return;
    event.preventDefault();
    const sup = link.parentElement as HTMLElement;
    const open = sup.nextElementSibling;
    if (open?.classList.contains('read-note-open')) {
      open.remove();
      link.setAttribute('aria-expanded', 'false');
      return;
    }
    const shown = document.createElement('span');
    shown.className = 'read-note-open';
    shown.id = `${link.id || note.id}-open`;
    shown.setAttribute('role', 'note');
    shown.append(inline(note));
    sup.after(shown);
    link.setAttribute('aria-expanded', 'true');
    link.setAttribute('aria-controls', shown.id);
  });
}

/**
 * Tome's notes in the margin (ADR 0536, ADR 0553): a copy of each note beside the block its first
 * reference is in. The stylesheet shows the copies, and hides the chapter's notes, only where Tome
 * has the room; anywhere else they are not drawn, so no one reads a note twice.
 */
export function marginNotes(article: HTMLElement) {
  const done = new Set<string>();
  for (const link of article.querySelectorAll<HTMLAnchorElement>(
    'sup.ls-fnref > a[href^="#note-"]',
  )) {
    const id = link.hash.slice(1);
    if (done.has(id)) continue;
    done.add(id);
    // An in-world document's notes are at its foot already.
    if (link.closest('.in-world')) continue;
    const note = article.querySelector(`[id="${CSS.escape(id)}"]`);
    const block = link.closest('section > *');
    if (!note || !block) continue;
    const aside = document.createElement('span');
    aside.className = 'read-margin-note';
    const number = document.createElement('b');
    number.textContent = `${link.textContent} `;
    aside.append(number, inline(note));
    block.before(aside);
  }
}
