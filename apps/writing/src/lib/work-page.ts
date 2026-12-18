// One page per work (ADR 0536). Write and Read are two states of the same page, the outline is a
// rail beside it, and nothing reloads: opening a part, switching state, or a structural change
// redraws in place and puts focus where the action says (ADR 0539).

import type { components } from '@lorenzo/api-client';
import type { bindShell, MenuItem, PaletteCommand } from '@lorenzo/app-shell';
import { openMenu } from '@lorenzo/app-shell';
import type { DraftPayload } from '@lorenzo/information-editor';
import { client, LorenzoApiError, unwrap } from './api';
import {
  chooseArchive,
  importArchive,
  rememberImport,
  showImportDetails,
  takeImport,
} from './archive-import';
import { askTitle, splitAfterCaret, undoSplit } from './blocks';
import { deleteWork, namedTogether, renameEntry, whatDeleteTakes } from './book';
import {
  CHAPTER_DRAG,
  compositionScreen,
  outlineOf,
  type ReadingAs,
  writingAddress,
} from './composition';
import { BRANDING_CSS_URL } from './config';
import { linkPartCommand, MISSING_PART, setWorkParts, workParts } from './cross-references';
import { askDelete } from './delete-dialog';
import type { Hit } from './find-in-work';
import { findPlace } from './find-place';
import { describeFocus, type FocusPlace, keepFocus, restore } from './focus-place';
import { askLook, type Look, lookLabel, setLook } from './look-sheet';
import { mentionCards } from './mentions';
import { outlineRail, type Rail } from './outline-rail';
import { hasOutline, pathToTop } from './outline-tree';
import { type PageHistory, pageHistory, Refused, type Step } from './page-history';
import { choosePart, composeAs, type PartKind, placePart } from './place-part';
import { reviewAddress } from './review';
import { settingsPlace } from './settings-place';
import { choiceOf, openShare, readWorkShare, restoreReaders, type WorkShare } from './share';
import { readersInWords } from './share-words';
import { freshly, instantly, onRefreshed } from './shared-read';
import { rememberWork, takeFresh } from './shelf-list';
import { readWorkTexts, type TextChange, writeTexts } from './work-texts';

type Shell = ReturnType<typeof bindShell>;
type Entry = Awaited<ReturnType<typeof outlineOf>>;
export type Mode = 'write' | 'read';
const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;
type WorkReader = components['schemas']['WorkReader'];
const mod = () => (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl');

/** What the page asks of the part mounted in Write. */
export type Mounted = {
  /** Save what is open, before the page changes; throws, in words, when it cannot. */
  leave(): Promise<void>;
  destroy(): void;
  /** The part's own entries in the page's ⋯ menu: how it is shown, what it can be made into, and
   * the rest, which the menu puts last (the prototype's order). */
  menu(): { view: MenuItem[]; work: MenuItem[]; other: MenuItem[] };
  /** Show or hide Details. */
  details(): void;
  /** The part's own entries in the palette. */
  commands?(): PaletteCommand[];
  /** Hide everything but the text, or show it again. */
  focusMode(): void;
  /** Show the source, or formatted again (Ctrl+/). */
  source(): void;
  /** Whether the writer is writing in it now: typing not saved yet, or the caret in a text. A
   * part is not drawn again under them (ADR 0556). */
  busy?(): boolean;
  /** Draw History and compare for the part into `host` (RFC 0058 M13); `leave` closes it. */
  history(host: HTMLElement, leave: () => void): Promise<void>;
  /** The part's texts as they are on the page now, unsaved typing included. */
  texts(): { payload: string; content: string }[];
  /** Put focus in the text `payload` with these characters of its source selected. */
  select(payload: string, start: number, end: number): void;
};

export type { DraftPayload };

/** What the page offers the part it mounts. */
export type PageHooks = {
  /** Read the outline and the part again, in place, then put focus at `place`. */
  refresh(place?: FocusPlace | null): Promise<void>;
  /** The part's outline changed and the part shows it already: the rail reads it again. */
  outlined(): void;
  /** Open another part of the work. */
  open(id: string): void;
  /** Say that a change was made on the server, with Undo when it can be taken back (ADR 0540). */
  done(title: string, undo?: () => Promise<void>, place?: FocusPlace | null): void;
  /** Say that a change was made in the part itself, as one step of the page's history. */
  step(step: Step): void;
  /** The page's one history, which the part records its typing in. */
  history: PageHistory;
  /** The part's name changed. */
  renamed(name: string): void;
  /** The part's own text has `words` words now, as the writer types. */
  counted(words: number): void;
  /** The part's number, if the work is numbered (ADR 0380), as "Chapter 2". */
  number(): string | undefined;
  /**
   * What the part's Add menu offers besides text and pictures: chapters, and Scenes, which are
   * placed `at` the Add chosen (after its text block `after`, or at the end when null), or after
   * the paragraph of `caret` in the block `after` (ADR 0552).
   */
  adds(at?: { after: string | null; caret?: number }): MenuItem[];
  /** The parts below this one, to list under its text, or null when it has none. */
  parts(): HTMLElement | null;
  /** The work's look, which a Word export takes its typefaces from (ADR 0553). */
  look(): Look;
};

export type MountPart = (
  host: HTMLElement,
  entry: string,
  hooks: PageHooks,
) => Promise<Mounted | null>;

/** The page's Undo and Redo as palette entries, Undo first (ADR 0540); none off a work's page. */
let commands: () => PaletteCommand[] = () => [];
export const pageCommands = () => commands();

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

const icon = (name: string) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `${SPRITE}#icon-${name}`);
  svg.append(use);
  return svg;
};

const iconButton = (name: string, label: string, key: string, title = label) => {
  const node = el('button', '', 'icon-button');
  node.type = 'button';
  node.dataset.fk = key;
  node.setAttribute('aria-label', label);
  node.title = title;
  node.append(icon(name));
  return node;
};

/** The address of a part of a work, in Write or Read. */
export const pageAddress = (tenant: string, entry: string, mode: Mode) =>
  writingAddress(tenant, entry, mode === 'read' ? 'read' : '');

/** What an address asks for: the part, the state, and whether it is the old outline page. */
export function readAddress(at: Location | URL) {
  const params = new URLSearchParams(at.search);
  const view = params.get('view');
  return {
    tenant: params.get('tenant'),
    entry: params.get('entry'),
    mode: (view === 'read' || at.pathname.startsWith('/read') ? 'read' : 'write') as Mode,
    outline: view === 'outline',
  };
}

export async function workPage(
  host: HTMLElement,
  options: {
    tenant: string;
    entry: string;
    mode: Mode;
    outline: boolean;
    shell: Shell;
    mount: MountPart;
    /** Start the reads that opening the part `id` will make, before it is chosen. */
    warm?: (id: string) => void;
  },
) {
  const { tenant, shell } = options;
  const chain = await pathToTop(tenant, options.entry);
  let top: Entry | undefined = chain[0];
  if (!top) throw new Error('This writing is not available.');
  if (top.kind === 'book') {
    const first = top.editions[0];
    if (!first) throw new Error('This Book has no Edition to open.');
    top = await outlineOf(tenant, first.id);
  }
  const work = top;
  // The Book the work is an Edition of, as Home lists it: an Edition is in no outline, so it is
  // found by its book, when the page was opened at the Edition or a part of it.
  const book =
    chain[0]?.kind === 'book'
      ? chain[0]
      : work.kind === 'edition' && work.book_id
        ? await outlineOf(tenant, work.book_id).catch(() => undefined)
        : undefined;
  /** What the work is called where its kind is said: "book", "chapter". */
  const kindWord = book ? 'book' : work.kind === 'scene_telling' ? 'scene' : work.kind;
  let node = chain.at(-1)?.kind === 'book' ? work.id : options.entry;
  let mode: Mode = options.mode;
  let place: 'settings' | null = null;
  /** A place drawn over the part, which stays open beneath it: History, or Find (ADR 0536). */
  let over: { kind: 'history' | 'find'; caret: FocusPlace | null } | null = null;
  let mounted: Mounted | null = null;
  let rail: Rail | null = null;
  const structured = hasOutline(work);

  // The frame: the rail, the page with its head, and a live region for what changed.
  const frame = el('div', '', 'work');
  // A name in the text opens its entry's card, in Write and in Read (ADR 0536).
  mentionCards(tenant, work.id);
  frame.dataset.mode = mode;
  // How Read and print show the work, and the type and measure Write takes from it (ADR 0553).
  let look: Look = work.look ?? 'plain';
  frame.dataset.look = look;
  const railBox = el('div', '', 'work-rail');
  railBox.id = 'work-rail';
  const scrim = el('div', '', 'work-scrim');
  scrim.hidden = true;
  const main = el('div', '', 'work-main');
  const head = el('header', '', 'work-head');
  const body = el('div', '', 'work-body');
  const live = el('div', '', 'visually-hidden');
  live.setAttribute('aria-live', 'polite');
  const placeBox = el('div', '', 'work-body work-over');
  placeBox.hidden = true;
  main.append(head, body, placeBox);
  frame.append(railBox, scrim, main);
  host.replaceChildren(frame, live);
  const keeper = keepFocus(frame);

  // The head: back, Outline, the work's title, Write/Read and ⋯, in that order (ADR 0536).
  const back = el('a', '', 'icon-button');
  back.dataset.fk = 'back';
  back.append(icon('back'));
  const outline = iconButton('layout-inspect', 'Outline', 'outline', `Outline (${mod()} \\)`);
  outline.setAttribute('aria-controls', 'work-rail');
  outline.hidden = !structured;
  const crumb = el('button', '', 'work-crumb');
  crumb.type = 'button';
  crumb.dataset.fk = 'crumb';
  crumb.title = `Rename the ${kindWord}`;
  // A book not named yet says so, and offers it, even beside the rail (the prototype's "Name it").
  const unnamed = () => /^Untitled( book)?$/.test(book?.name ?? work.name);
  const drawCrumb = () => {
    const hint = el('span', 'Name it', 'work-hint');
    hint.prepend(icon('edit'));
    crumb.replaceChildren(el('span', book?.name ?? work.name, 'crumb-name'));
    if (unnamed()) crumb.append(hint);
  };
  drawCrumb();
  const grow = el('span', '', 'grow');
  const modes = el('div', '', 'segmented-control work-mode');
  modes.setAttribute('role', 'group');
  modes.setAttribute('aria-label', 'Write or read');
  const modeButton = (value: Mode, label: string) => {
    const button = el('button', label);
    button.type = 'button';
    button.dataset.fk = `m-${value}`;
    button.title = `${label} (${mod()} E)`;
    button.addEventListener('click', () => void setMode(value));
    return button;
  };
  const writeButton = modeButton('write', 'Write');
  const readButton = modeButton('read', 'Read');
  modes.append(writeButton, readButton);
  const more = iconButton('more', 'More for this work', 'more');
  more.setAttribute('aria-haspopup', 'menu');
  // Share names who reads the work in words, and opens who can read it (ADR 0536, ADR 0546 R3).
  const shareButton = el('button', '', 'work-share');
  shareButton.type = 'button';
  shareButton.dataset.fk = 'share';
  shareButton.setAttribute('aria-haspopup', 'dialog');
  const shareWords = el('span', '', 'who');
  const drawShare = (words: string, open: boolean) => {
    shareButton.replaceChildren(icon(open ? 'visibility' : 'private'), shareWords);
    shareWords.textContent = words;
    shareButton.append(el('span', 'Share', 'lbl'));
    shareButton.title = `Share: ${words}`;
  };
  drawShare('Share', false);
  // Only the latest read draws: one begun earlier and answered later never says older readers.
  let shareDrawn = 0;
  const drawReaders = (readers: WorkShare['readers'], words: string) =>
    drawShare(words, readers.is_public || choiceOf(readers) !== 'staff');
  const readShare = () => {
    const turn = ++shareDrawn;
    const shareRead = readWorkShare(tenant, work.id, book?.id ?? null);
    void shareRead
      .then((s) => turn === shareDrawn && drawReaders(s.readers, s.words))
      .catch(() => turn === shareDrawn && drawShare('Share', false));
    return shareRead;
  };
  void readShare();
  const share = async () => {
    try {
      // Read again: parts and passages may have come since the page opened.
      const current = await readShare();
      const saved = await openShare({ tenant, title: book?.name ?? work.name, share: current });
      if (saved) {
        // The head says the readers just saved at once; the read after it only confirms them.
        const words = readersInWords(saved.readers, saved.names);
        shareDrawn++;
        drawReaders(saved.readers, words);
        void readShare();
        const choice = choiceOf(saved.readers);
        // One step of the page's history, with Undo (ADR 0540), said as the prototype says it.
        done(
          choice === 'staff'
            ? 'Only GMs and Authors can read it'
            : choice === 'everyone'
              ? 'Shared with everyone in this library'
              : `Shared with ${words}`,
          async () => {
            await restoreReaders(tenant, saved.before);
            // Back to the readers it had when Share opened, said at once, then read again.
            shareDrawn++;
            drawReaders(current.readers, current.words);
            await readShare();
          },
        );
      }
    } catch (error) {
      say(error instanceof Error ? error.message : 'Who reads this work could not be read.');
    }
    if (shareButton.isConnected) shareButton.focus();
  };
  shareButton.addEventListener('click', () => void share());

  // Reading as, beside Share in Read (ADR 0569): one of the readers Share names, whose copy the
  // API gives. It is there only when the work has readers beyond GMs and Authors, and it ends
  // with Read: Write, or another work, reads as you again. The choice isn't kept.
  let readingAs: ReadingAs | null = null;
  let readers: WorkReader[] = [];
  /** Whether the status bar's count was said for a reader on this page. */
  let countedAs = false;
  const readAsButton = el('button', '', 'work-readas');
  readAsButton.type = 'button';
  readAsButton.dataset.fk = 'readas';
  readAsButton.setAttribute('aria-haspopup', 'menu');
  readAsButton.hidden = true;
  // In Focus the head is hidden; a chip says whose copy is shown.
  const asChip = el('p', '', 'work-readas-chip');
  asChip.hidden = true;
  const drawReadAs = () => {
    const name = readingAs?.name ?? 'you';
    readAsButton.replaceChildren(
      icon('eye'),
      el('span', 'Reading as', 'lbl'),
      ' ',
      el('b', name),
      icon('expand'),
    );
    readAsButton.hidden = mode !== 'read' || Boolean(place || over) || !readers.length;
    asChip.replaceChildren(icon('eye'), `Reading as ${name}`);
    asChip.hidden = !(readingAs && mode === 'read' && frame.hasAttribute('data-focus'));
  };
  let readersRead = 0;
  const loadReaders = async () => {
    const turn = ++readersRead;
    const got = await client
      .GET('/tenants/{tenant_id}/writing/entries/{id}/readers', {
        params: { path: { tenant_id: tenant, id: work.id } },
      })
      .then(unwrap)
      // Only those who write the work read it as someone else: for anyone else, nothing.
      .catch(() => []);
    if (turn !== readersRead) return;
    readers = got;
    drawReadAs();
  };
  readAsButton.addEventListener('click', () => {
    const choose = (next: ReadingAs | null) => () =>
      void (async () => {
        readingAs = next;
        await open(node, { mode: 'read', push: false, focus: { kind: 'key', key: 'readas' } });
        say(`Reading as ${readingAs?.name ?? 'you'}`);
      })();
    const items: MenuItem[] = [
      { heading: 'Read it as' },
      { label: 'You, the author: every passage', checked: !readingAs, run: choose(null) },
      ...readers.map((reader) => ({
        label:
          reader.kind === 'everyone'
            ? 'Everyone in this library'
            : reader.kind === 'group'
              ? `${reader.name}: what all of them can read`
              : reader.name,
        checked: readingAs?.reader === reader.reader,
        run: choose({
          reader: reader.reader,
          name: reader.kind === 'everyone' ? 'everyone' : reader.name,
        }),
      })),
    ];
    openMenu(readAsButton, items, { label: 'Reading as', sprite: SPRITE });
  });
  head.append(back, outline, crumb, grow, readAsButton, shareButton, modes, more);

  const say = (text: string) => {
    live.textContent = '';
    setTimeout(() => {
      live.textContent = text;
    }, 30);
  };

  // The rail: pinned where it fits, a sheet with a scrim below 1100px, `inert` when closed.
  const wide = window.matchMedia('(min-width: 1100px)');
  let railOpen = structured && wide.matches;
  const drawRail = () => {
    const sheet = !wide.matches;
    frame.dataset.rail = !structured ? 'none' : railOpen ? (sheet ? 'sheet' : 'open') : 'closed';
    railBox.inert = !railOpen;
    scrim.hidden = !(railOpen && sheet);
    outline.setAttribute('aria-expanded', String(railOpen));
    // The title is in the rail when the rail shows it, unless it is still to be named.
    crumb.hidden = railOpen && !sheet && !unnamed();
  };
  const toggleRail = (open = !railOpen, focus = true) => {
    railOpen = structured && open;
    drawRail();
    if (focus && railOpen) railBox.querySelector<HTMLElement>('[data-row][tabindex="0"]')?.focus();
    else if (focus) outline.focus();
  };
  wide.addEventListener('change', () => {
    railOpen = structured && wide.matches;
    drawRail();
  });
  outline.addEventListener('click', () => toggleRail());
  scrim.addEventListener('click', () => toggleRail(false));
  railBox.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !wide.matches && railOpen) {
      event.preventDefault();
      toggleRail(false);
    }
  });

  const drawHead = () => {
    const away = place || over;
    back.href = away ? pageAddress(tenant, node, mode) : `/?${new URLSearchParams({ tenant })}`;
    const name = node === work.id ? work.name : (rail?.name(node) ?? 'the page');
    const label = away ? `Back to “${name}”` : 'Your writing';
    back.setAttribute('aria-label', label);
    back.title = label;
    writeButton.setAttribute('aria-pressed', String(mode === 'write' && !away));
    readButton.setAttribute('aria-pressed', String(mode === 'read' && !away));
    frame.dataset.mode = away ? 'place' : mode;
    drawReadAs();
  };

  // The rail's first read, which says what each part is: what the ⋯ menu offers waits for it.
  let railRead: Promise<void> = Promise.resolve();
  const loadRail = () => {
    railRead = readRail();
    return railRead;
  };
  const readRail = async () => {
    if (!structured) return;
    const next = await outlineRail(tenant, work, node, {
      open: (id, focus) =>
        void open(id, { focus: focus === 'row' ? { kind: 'row', entry: id } : 'page' }),
      refresh: (focus) => refresh(focus),
      settle: async () => {
        await mounted?.leave();
      },
      done: (title, undo) => done(title, undo),
      refuse: (text) => {
        say(text);
        shell?.toast({ kind: 'error', title: text });
      },
      settings: (section) => void openSettings(section),
      ...(book ? { importEdition: () => void importEdition() } : {}),
      hide: () => toggleRail(false),
      made: async (id) => {
        await loadRail();
        await open(id, { focus: { kind: 'title' } });
        nameIt();
      },
      warm: (id) => options.warm?.(id),
    }).catch(() => null);
    if (!next) return;
    rail = next;
    // What a cross-reference can name: the parts below the top, in reading order (ADR 0568).
    setWorkParts(
      tenant,
      work.id,
      next.rows
        .filter((row) => row.parent !== null)
        .map((row) => ({
          id: row.id,
          name: next.name(row.id),
          number: next.number(row.id),
          level: row.level,
        })),
    );
    railBox.replaceChildren(next.element);
    drawRail();
    fillParts();
  };

  /** The part's title, selected, to type its name over: a part just made is "Untitled". */
  const nameIt = () => {
    const title = body.querySelector<HTMLElement>('[data-page-title]');
    if (!title?.isContentEditable) return;
    title.focus();
    const range = document.createRange();
    range.selectNodeContents(title);
    document.getSelection()?.removeAllRanges();
    document.getSelection()?.addRange(range);
    say('Chapter added. Type its title.');
  };

  /** Whether the part shown can hold parts of its own: an Edition or a Chapter of an outline. */
  const holds = () =>
    Boolean(rail) &&
    ['edition', 'chapter'].includes((node === work.id ? work.kind : rail?.kind(node)) ?? '');

  /**
   * Place what was written elsewhere in the part shown, with Undo: a Chapter at the end, a Scene
   * `at` the Add chosen, or after the caret's paragraph, its block split there first (ADR 0552).
   */
  const placeHere = async (
    kind: PartKind,
    at: { after: string | null; caret?: number } = { after: null },
  ) => {
    const parent = node;
    const part = await choosePart(tenant, kind, parent);
    if (!part) return;
    try {
      await mounted?.leave();
      const split =
        kind === 'scene' && at.after && at.caret !== undefined
          ? await splitAfterCaret(tenant, parent, at.after, at.caret)
          : null;
      const { placed, before } = await placePart(tenant, parent, kind, part, at.after);
      await refresh(kind === 'scene' ? { kind: 'key', key: `scene-${placed}` } : undefined);
      done(`Placed “${part.name}”`, async () => {
        await composeAs(tenant, parent, before);
        // The text split for it is one block again.
        if (split) await undoSplit(tenant, parent, split.operation, null);
      });
    } catch (error) {
      tell('error', error instanceof Error ? error.message : 'It could not be placed here.');
    }
  };

  /** The Add menu's own entries for the part shown (the prototype's "+ Add"). */
  const addsHere = (at?: { after: string | null; caret?: number }): MenuItem[] =>
    holds()
      ? [
          {
            label: node === work.id ? 'A chapter' : 'A chapter inside this one',
            icon: 'kind-chapter-add',
            run: () => void rail?.add(node),
          },
          {
            label: 'A chapter you wrote before…',
            icon: 'kind-chapter',
            run: () => void placeHere('chapter'),
          },
          {
            label: 'A Scene from elsewhere…',
            icon: 'kind-scene',
            run: () => void placeHere('scene', at),
          },
        ]
      : [];

  // The Chapters below the part shown, one row each, as the prototype lists them under its text. One
  // list for the page, filled again whenever the rail is read or another part is shown.
  const partsBox = el('ul', '', 'work-parts');
  partsBox.setAttribute('aria-label', 'In this part');
  const fillParts = () => {
    // Scenes stand in the text, where the outline places them (ADR 0552): the rows are Chapters.
    const ids = (rail?.children(node) ?? []).filter((id) => rail?.kind(id) === 'chapter');
    partsBox.hidden = !ids.length;
    partsBox.replaceChildren(
      ...ids.map((id) => {
        const item = el('li');
        const row = el('button', '', 'work-part');
        row.type = 'button';
        row.dataset.fk = `part-${id}`;
        const words = rail?.words(id) ?? 0;
        row.append(
          icon(rail?.kind(id) === 'chapter' ? 'kind-chapter' : 'kind-scene'),
          el('span', rail?.place(id) ?? '', 'n'),
          el('span', rail?.name(id) ?? 'Untitled', 'grow'),
          el('span', `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`, 'w'),
        );
        row.addEventListener('click', () => void open(id));
        // Read ahead under the pointer or with the focus, as the rail's rows do.
        row.addEventListener('pointerenter', () => options.warm?.(id));
        row.addEventListener('focus', () => options.warm?.(id));
        // Here as in the rail: Alt and the arrows move it among the others, ⋯ has the rail's
        // menu, and dragged it goes before or after another, or onto a row of the rail.
        const here: FocusPlace = { kind: 'key', key: `part-${id}` };
        row.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
        row.addEventListener('keydown', (event) => {
          if (!event.altKey || event.ctrlKey || event.metaKey) return;
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
          event.preventDefault();
          void rail?.reorder(id, event.key === 'ArrowUp' ? -1 : 1, here);
        });
        row.draggable = true;
        row.addEventListener('dragstart', (event) => {
          event.dataTransfer?.setData(CHAPTER_DRAG, `${node}|${id}`);
          if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
          partDragged = id;
          setTimeout(() => {
            if (partDragged === id) row.dataset.dragging = '';
          });
        });
        row.addEventListener('dragend', () => {
          partDragged = null;
          delete row.dataset.dragging;
        });
        const half = (event: DragEvent) => {
          const box = row.getBoundingClientRect();
          return event.clientY > box.top + box.height / 2 ? 'after' : 'before';
        };
        row.addEventListener('dragover', (event) => {
          if (!partDragged || partDragged === id || !ids.includes(partDragged)) return;
          event.preventDefault();
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
          row.dataset.drop = half(event);
        });
        row.addEventListener('dragleave', () => {
          delete row.dataset.drop;
        });
        row.addEventListener('drop', (event) => {
          delete row.dataset.drop;
          const dragged = partDragged;
          if (!dragged || dragged === id || !ids.includes(dragged)) return;
          event.preventDefault();
          rail?.drop(dragged, id, half(event), { kind: 'key', key: `part-${dragged}` });
        });
        const more = el('button', '', 'icon-button work-part-more');
        more.type = 'button';
        more.dataset.fk = `part-more-${id}`;
        more.setAttribute('aria-label', `More for “${rail?.name(id) ?? 'Untitled'}”`);
        more.setAttribute('aria-haspopup', 'menu');
        more.append(icon('more'));
        more.addEventListener('click', () => rail?.menu(more, id));
        item.append(row, more);
        return item;
      }),
    );
  };
  /** The part of this page's list being dragged, to drop before or after another of them. */
  let partDragged: string | null = null;
  const partsHere = () => {
    fillParts();
    return partsBox;
  };

  /**
   * Put the part `node` on the page in the current state, with nothing reloaded. One draw at a time,
   * so the last one asked for is the one left; the old part is inert until the new one replaces it.
   */
  let drawing: Promise<void> = Promise.resolve();
  let asked = 0;
  const draw = (): Promise<void> => {
    const ticket = ++asked;
    // A draw waiting its turn draws the page as it is when its turn comes: one asked for after it
    // would draw the same page again over the reader, so only the last one waiting draws, and the
    // others are done when it is.
    const run = () => (ticket === asked ? drawNow() : undefined);
    const next = drawing.then(run, run);
    drawing = next.catch(() => {});
    return next.then(() => (ticket === asked ? undefined : drawing));
  };
  const drawNow = async () => {
    // Only what is there now goes inert: the new part may show before its draw is done.
    for (const old of body.children) if (old instanceof HTMLElement) old.inert = true;
    body.setAttribute('aria-busy', 'true');
    try {
      await drawPart();
    } finally {
      for (const left of body.children) if (left instanceof HTMLElement) left.inert = false;
      body.removeAttribute('aria-busy');
    }
  };
  // Details asked for while a part is drawn is the next part's: it is opened, or closed, once that
  // part is on the page. A part drawn again keeps Details as it was (writing.ts).
  let detailsAsked = false;
  const details = () => {
    if (mounted) mounted.details();
    else detailsAsked = !detailsAsked;
  };
  const drawPart = async () => {
    // The part shown stays, inert, until the next one is drawn over it: the page never goes blank
    // while the next part is read.
    const previous = mounted;
    mounted = null;
    try {
      await drawNext();
    } finally {
      previous?.destroy();
    }
    // Read and the places have no Details.
    if (detailsAsked && mounted) (mounted as Mounted).details();
    detailsAsked = false;
  };
  const drawNext = async () => {
    drawHead();
    rail?.current(node);
    const hooks: PageHooks = {
      refresh: (focus) => refresh(focus),
      outlined: () => void loadRail().catch(() => {}),
      open: (id) => void open(id),
      done: (title, undo, focus) => done(title, undo, focus),
      step: (step) => record(step),
      history: steps,
      look: () => look,
      renamed: (name) =>
        void (async () => {
          // The new name everywhere it is shown: the crumb, the rail, Home, and "Back to" in a
          // place. The Book's first Edition and the Book carry one name (book.ts).
          if (node === work.id) {
            if (book && namedTogether(work, book) && book.name !== name)
              book.name = await renameEntry(tenant, book.id, name).catch(() => book.name);
            work.name = name;
            drawCrumb();
            drawRail();
            remember();
          }
          drawHead();
          await loadRail();
          drawHead();
        })(),
      counted: (words) => rail?.count(node, words),
      number: () => {
        const n = rail?.number(node);
        if (!n) return undefined;
        const kind = rail?.kind(node);
        return kind === 'chapter' ? `Chapter ${n}` : n;
      },
      adds: (at) => addsHere(at),
      parts: () => partsHere(),
    };
    if (place === 'settings') {
      const part = node === work.id ? work : await outlineOf(tenant, node);
      if (part.kind === 'carrier') {
        await compositionScreen(body, tenant, node, false, {
          embedded: true,
          changed: () => refresh({ kind: 'key', key: 'back' }),
        });
        body.querySelector('h1')?.setAttribute('data-page-title', '');
        return;
      }
      const shown = el('div', '', 'work-place');
      body.replaceChildren(shown);
      await settingsPlace(shown, tenant, part, work, {
        saved: () => loadRail(),
        // Another Edition is a work of its own, on a page of its own.
        open: (id) => location.assign(pageAddress(tenant, id, 'write')),
        top: () => void open(work.id, { place: 'settings', focus: { kind: 'title' } }),
        done: (title, undo) => done(title, undo),
      });
      return;
    }
    if (mode === 'read') {
      void loadReaders();
      // Read is the assembled work (ADR 0536): the whole of it, at the part being read, as you
      // read it, or as the reader chosen reads it (ADR 0569). A draw asked for after this one, a
      // look chosen while it reads, stops it, so the next starts at once.
      const reading = readingAs;
      const ticket = asked;
      const stale = () => ticket !== asked;
      let drawn: { words: number } | undefined;
      try {
        drawn = await compositionScreen(body, tenant, work.id, true, {
          embedded: true,
          stale,
          ...(reading ? { as: reading } : {}),
        });
      } catch (error) {
        if (stale()) return;
        if (!reading) throw error;
        // A failed answer shows nothing of the reader's: the writer's copy again, never a guess.
        readingAs = null;
        drawReadAs();
        const text = `Couldn’t read it as ${reading.name}`;
        say(text);
        shell?.toast({ kind: 'error', title: text });
        drawn = await compositionScreen(body, tenant, work.id, true, { embedded: true, stale });
      }
      if (stale()) return;
      if (drawn && (readingAs || countedAs)) {
        // The count says whose copy it counts (the prototype's "{n} words as Mira reads it").
        countedAs = Boolean(readingAs);
        const words = `${drawn.words.toLocaleString()} ${drawn.words === 1 ? 'word' : 'words'}`;
        const text = readingAs ? `${words} as ${readingAs.name} reads it` : words;
        shell?.statusBar({ parts: [{ id: 'words', text, label: text, phone: true }] });
      }
      const at = node === work.id ? null : body.querySelector<HTMLElement>(`#element-${node}`);
      const title = at ?? body.querySelector('h1');
      title?.setAttribute('data-page-title', '');
      title?.setAttribute('tabindex', '-1');
      at?.scrollIntoView({ block: 'start' });
      return;
    }
    mounted = await options.mount(body, node, hooks);
  };

  /** Read the outline and the part again, in place, and put focus at `focus`. */
  const refresh = (focus: FocusPlace | null = keeper.current()) => {
    freshly();
    return keeper.around(async () => {
      await Promise.all([loadRail(), draw()]);
    }, focus);
  };
  // A part opened again is drawn from what was read before, at once, and each read is made again
  // behind it: when one answers otherwise, the part is drawn again, unless the writer is writing
  // in it, or something is open over it (ADR 0556).
  let again: ReturnType<typeof setTimeout> | undefined;
  onRefreshed(() => {
    clearTimeout(again);
    again = setTimeout(() => {
      if (!mounted || mounted.busy?.() || over || place) return;
      void refresh().catch(() => {});
    }, 120);
  });

  // One history for the page's lifetime, typing and structure in the order they happened (ADR 0540).
  const steps = pageHistory();

  /** A step of the history made: say so, with Undo for that step only. */
  const record = (step: Step) => {
    steps.push(step);
    say(step.title);
    shell?.toast({
      kind: 'undo',
      title: step.title,
      action: { label: 'Undo', run: () => void undo(step) },
    });
  };

  /** A change was made on the server: say so, with Undo when it can be taken back. */
  const done = (title: string, back?: () => Promise<void>, focus?: FocusPlace | null) => {
    if (!back) {
      say(title);
      shell?.toast({ kind: 'ok', title });
      return;
    }
    const at = focus ?? keeper.current();
    record({
      title,
      part: node,
      outline: true,
      undo: async () => {
        await mounted?.leave();
        try {
          await back();
        } catch (error) {
          // The server refuses an undo only when its own text changed since (ADR 0543).
          if (error instanceof LorenzoApiError && [409, 412].includes(error.status))
            throw new Refused();
          throw error;
        }
        await refresh(at);
      },
    });
  };

  /** Open the part a step was made in, in Write, then run it. */
  const around = async (step: Step, run: () => Promise<void>) => {
    if (step.part !== node || mode !== 'write' || place)
      await open(step.part, { mode: 'write', place: null, focus: null });
    if (step.part !== node || (!mounted && !step.outline))
      throw new Error('Save your changes first, then try again.');
    await run();
  };

  /** Say why a step was not undone; one that no longer applies sends the writer to History. */
  const refuse = (error: unknown, step: Step) => {
    const text = error instanceof Error ? error.message : 'This could not be undone.';
    say(text);
    shell?.toast({
      kind: 'error',
      title: text,
      ...(error instanceof Refused
        ? {
            action: {
              label: 'Open History',
              run: () =>
                void (async () => {
                  if (step.part !== node || mode !== 'write' || place)
                    await open(step.part, { mode: 'write', place: null, focus: null });
                  await openOver('history');
                })(),
            },
          }
        : {}),
    });
  };

  // One step at a time: a held Ctrl+Z undoes in order, never two at once.
  let queue: Promise<unknown> = Promise.resolve();
  const later = (work: () => Promise<void>) => {
    queue = queue.then(work, work);
    return queue;
  };
  /** Undo `step`, or the last step; a message's Undo names its own. */
  const undo = (step?: Step) =>
    later(async () => {
      const target = step ?? steps.last();
      if (!target) return say('Nothing to undo');
      try {
        if (await steps.undo(target, around)) say(`Undone: ${target.title}`);
      } catch (error) {
        refuse(error, target);
      }
    });
  const redo = () =>
    later(async () => {
      const target = steps.next();
      if (!target) return say('Nothing to redo');
      try {
        if (await steps.redo(around)) say(`Redone: ${target.title}`);
      } catch (error) {
        refuse(error, target);
      }
    });
  commands = () => {
    const last = steps.last();
    const next = steps.next();
    return [
      {
        id: 'writing.find',
        name: 'Find in work',
        keys: `${mod()} F`,
        keywords: ['search', 'find'],
        run: () => void openOver('find'),
      },
      {
        id: 'writing.replace',
        name: 'Replace in work',
        keys: `${mod()} H`,
        keywords: ['replace', 'rename'],
        run: () => void openOver('find', { replace: true }),
      },
      {
        id: 'writing.focus',
        name: frame.hasAttribute('data-focus') ? 'Leave focus' : 'Focus',
        keys: `${mod()} ⇧ F`,
        keywords: ['focus', 'distraction', 'full screen', 'table'],
        run: toggleFocus,
      },
      {
        id: 'writing.look',
        name: 'Look',
        keywords: ['look', 'style', 'book', 'tome', 'scroll', 'theme', 'appearance'],
        run: () => void chooseLook(),
      },
      ...(book
        ? [
            {
              id: 'writing.import-edition',
              name: 'Import an Edition',
              keywords: ['import', 'archive', 'zip', 'edition', 'issue'],
              run: () => void importEdition(),
            },
          ]
        : []),
      ...(mounted?.commands?.() ?? []),
      ...(mode === 'write' && linkPartCommand() && workParts().length
        ? [
            {
              id: 'writing.link-part',
              name: 'Link to a part…',
              keywords: ['cross-reference', 'reference', 'link', 'chapter', 'part', 'see'],
              run: () => linkPartCommand()?.(),
            },
          ]
        : []),
      {
        id: 'writing.print',
        name: 'Print',
        keys: `${mod()} P`,
        keywords: ['print', 'pdf', 'paper'],
        run: () => void print(),
      },
      {
        id: 'writing.history',
        name: 'History and compare',
        keywords: ['versions', 'revisions', 'restore', 'compare'],
        run: () => void openOver('history'),
      },
      ...(last
        ? [
            {
              id: 'writing.undo',
              name: `Undo: ${last.title}`,
              keys: `${mod()} Z`,
              keywords: ['undo', 'back'],
              pinned: true,
              run: () => void undo(),
            },
          ]
        : []),
      ...(next
        ? [
            {
              id: 'writing.redo',
              name: `Redo: ${next.title}`,
              keys: `${mod()} ⇧ Z`,
              keywords: ['redo', 'again'],
              run: () => void redo(),
            },
          ]
        : []),
    ];
  };

  const address = () =>
    place === 'settings'
      ? writingAddress(tenant, node, 'outline')
      : pageAddress(tenant, node, mode);

  /** Open the part `id` in `next` state; the old part is saved first. */
  const open = async (
    id: string,
    how: {
      mode?: Mode;
      push?: boolean;
      focus?: FocusPlace | 'page' | null;
      place?: 'settings' | null;
      /** An element of the part to show and focus, as `#element-…`. */
      hash?: string;
    } = {},
  ) => {
    try {
      await mounted?.leave();
    } catch (error) {
      const text = error instanceof Error ? error.message : 'Save your changes first.';
      say(text);
      shell?.toast({ kind: 'error', title: text });
      return;
    }
    if (over) closeOver(false);
    const was = { node, mode, place };
    node = id;
    mode = how.mode ?? mode;
    place = how.place ?? null;
    const hash = how.hash ?? '';
    if (
      how.push !== false &&
      address() + hash !== location.pathname + location.search + location.hash
    )
      history.pushState({ node, mode, place }, '', address() + hash);
    const focus = how.focus === 'page' || how.focus === undefined ? null : how.focus;
    // Saved first, then drawn from what is kept (ADR 0556).
    instantly();
    await keeper.around(async () => {
      await draw();
      if (was.node !== node && !wide.matches && railOpen) toggleRail(false, false);
    }, focus ?? { kind: 'title' });
    if (hash) show(hash);
    remember();
  };

  // Where the person stopped, for the shelf's Continue (ADR 0536): the part, under the work the
  // shelf lists it as (a Book for its Editions and Chapters).
  const listed = chain[0] ?? work;
  const remember = () =>
    rememberWork({
      tenant,
      entry: node,
      work: listed.book_id ?? listed.id,
      name: listed.name,
      part: node === work.id ? undefined : (rail?.name(node) ?? undefined),
    });

  /** Bring the element `hash` names into view, focused, as following a link to it does. */
  const show = (hash: string) => {
    const target = body.querySelector<HTMLElement>(
      `#${CSS.escape(decodeURIComponent(hash.slice(1)))}`,
    );
    if (!target) return false;
    if (!target.matches('a[href], button, input, textarea, select, [tabindex]'))
      target.tabIndex = -1;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: 'start' });
    return true;
  };

  // The caret as Write left it, so that Read and back puts it where it was.
  let caret: FocusPlace | null = null;
  const setMode = async (next: Mode) => {
    if (next === mode && !place) return;
    // Keep the passage in view and focused (ADR 0539): the text with the caret, or the passage of
    // the reading that has focus, found before the page changes under it.
    const at = keeper.current();
    const reading = document.activeElement?.closest<HTMLElement>('[id^="element-"]');
    const passage =
      mode === 'read' && reading?.isConnected && body.contains(reading)
        ? reading.id.slice('element-'.length)
        : at?.kind === 'text'
          ? at.payload
          : null;
    if (mode === 'write' && at?.kind === 'text') caret = at;
    // Read as ends with Read (ADR 0569).
    if (next === 'write') readingAs = null;
    await open(node, { mode: next, focus: null });
    const target =
      passage && next === 'read'
        ? body.querySelector<HTMLElement>(`#element-${CSS.escape(passage)}`)
        : null;
    if (target) {
      target.tabIndex = -1;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    } else if (
      next === 'write' &&
      passage &&
      // The caret where it was, when this is the text it was in.
      restore(
        frame,
        caret?.kind === 'text' && caret.payload === passage
          ? caret
          : { kind: 'text', payload: passage, start: 0, end: 0 },
      )
    ) {
      // The caret is back in the passage.
    } else if (next === 'write' && at?.kind === 'key') restore(frame, at);
    else (next === 'read' ? readButton : writeButton).focus();
    say(next === 'read' ? 'Reading' : 'Writing');
  };

  // A part with an outline of its own has its settings: a Book's Edition, a Chapter, a Carrier.
  const hasSettings = () =>
    ['book', 'edition', 'chapter', 'carrier'].includes(
      (node === work.id ? work.kind : rail?.kind(node)) ?? '',
    ) && !work.joined;
  const openSettings = async (section?: 'editions') => {
    await open(node, { place: 'settings', focus: { kind: 'title' } });
    if (section) {
      const at = body.querySelector<HTMLElement>(`[data-section="${section}"]`);
      at?.scrollIntoView({ block: 'start' });
      at?.querySelector<HTMLElement>('button, input, a[href]')?.focus();
    }
  };

  // History and Find are places drawn over the part, which stays open beneath them, unsaved typing
  // and caret included (ADR 0536); the head's back arrow and Escape return to it.
  const openOver = async (
    kind: 'history' | 'find',
    start: { query?: string; replace?: boolean } = {},
  ) => {
    if (mode !== 'write' || place) await open(node, { mode: 'write', place: null, focus: null });
    const part = mounted;
    if (kind === 'history' && !part) {
      tell('error', 'This part has no saved versions of its own.');
      return;
    }
    over = { kind, caret: over?.caret ?? keeper.current() };
    body.hidden = true;
    placeBox.hidden = false;
    placeBox.replaceChildren();
    drawHead();
    if (!wide.matches && railOpen) toggleRail(false, false);
    if (kind === 'history' && part) {
      await part.history(placeBox, () => closeOver());
      placeBox.querySelector<HTMLElement>('[data-place-title]')?.focus();
    } else await findPlace(placeBox, findHooks(), start);
    say(kind === 'history' ? 'History and compare' : 'Find in work');
  };
  const closeOver = (focus = true) => {
    if (!over) return;
    const at = over.caret;
    over = null;
    placeBox.replaceChildren();
    placeBox.hidden = true;
    body.hidden = false;
    drawHead();
    if (focus && !(at && restore(frame, at))) restore(frame, { kind: 'title' });
  };
  placeBox.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    closeOver();
  });

  const tell = (kind: 'ok' | 'error', title: string) => {
    say(title);
    shell?.toast({ kind, title });
  };

  /** Write `changes` to the work's texts and record them as one step, undone the same way. */
  const replaceTexts = async (changes: TextChange[], title: string) => {
    await mounted?.leave();
    const swap = (list: TextChange[]) => list.map((c) => ({ ...c, from: c.to, to: c.from }));
    const write = async (list: TextChange[], refuse?: () => Error) => {
      await mounted?.leave();
      try {
        return await writeTexts(tenant, list, refuse);
      } finally {
        await refresh(over ? null : keeper.current());
      }
    };
    const stepOf = (written: TextChange[], name: string): Step => ({
      title: name,
      part: node,
      undo: async () => {
        await write(swap(written));
      },
      redo: async () => {
        await write(written);
      },
    });
    try {
      const written = await write(
        changes,
        () => new Error('A text changed since it was searched. Search again, then replace.'),
      );
      record(stepOf(written, title));
    } catch (error) {
      // What was written before the refusal is one step too, so that Undo can take it back.
      const written = (error as { written?: TextChange[] }).written ?? [];
      if (written.length) record(stepOf(written, `${title}, in part`));
      throw error;
    }
  };

  const findHooks = () => ({
    work: work.id,
    texts: async () => {
      const all = await readWorkTexts(tenant, work.id);
      // The part on the page as it is now, unsaved typing and new texts included.
      const live = new Map((mounted?.texts() ?? []).map((t) => [t.payload, t.content]));
      const read = all.map((t) =>
        t.entry === node && live.has(t.payload) ? { ...t, content: live.get(t.payload) ?? '' } : t,
      );
      for (const [payload, content] of live)
        if (!all.some((t) => t.payload === payload)) read.push({ entry: node, payload, content });
      return read;
    },
    name: (id: string) => (id === work.id ? work.name : (rail?.name(id) ?? 'This part')),
    open: (hit: Hit) =>
      void (async () => {
        closeOver(false);
        if (hit.entry !== node || mode !== 'write')
          await open(hit.entry, { mode: 'write', focus: null });
        mounted?.select(hit.payload, hit.start, hit.end);
      })(),
    replace: replaceTexts,
    tell,
    undoKeys: `${mod()} Z`,
  });

  /** The words selected now, as Find starts with them: one line, not a whole passage. */
  const selected = () => {
    const active = document.activeElement;
    const text =
      active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement
        ? active.value.slice(active.selectionStart ?? 0, active.selectionEnd ?? 0)
        : (document.getSelection()?.toString() ?? '');
    return text.includes('\n') || text.length > 100 ? '' : text;
  };

  // Focus hides the chrome and keeps one way out on the page: "Leave focus", which fades in on any
  // pointer, touch or Tab, and fades out again when left alone (ADR 0536).
  const leave = el('button', 'Leave focus', 'btn btn-secondary work-leave');
  leave.type = 'button';
  leave.dataset.fk = 'leave-focus';
  leave.hidden = true;
  // Its key is shown, and announced as a key, not read out as part of its name.
  const esc = el('kbd', 'Esc');
  esc.setAttribute('aria-hidden', 'true');
  leave.append(' ', esc);
  leave.setAttribute('aria-keyshortcuts', 'Escape');
  leave.addEventListener('click', () => toggleFocus());
  frame.append(leave, asChip);
  let sleep: ReturnType<typeof setTimeout> | undefined;
  const wake = () => {
    if (!frame.hasAttribute('data-focus')) return;
    leave.dataset.awake = '';
    clearTimeout(sleep);
    sleep = setTimeout(() => delete leave.dataset.awake, 2500);
  };
  for (const kind of ['pointermove', 'pointerdown', 'touchstart'] as const)
    window.addEventListener(kind, wake, { passive: true });
  const toggleFocus = () => {
    const active = frame.toggleAttribute('data-focus');
    for (const part of document.querySelectorAll<HTMLElement>('[data-site-header], footer'))
      part.hidden = active;
    head.hidden = active;
    leave.hidden = !active;
    if (active && railOpen) toggleRail(false, false);
    mounted?.focusMode();
    drawReadAs();
    if (active) wake();
    else {
      clearTimeout(sleep);
      delete leave.dataset.awake;
    }
    say(active ? 'Focus. Press Esc to leave it.' : 'Left focus');
  };

  // In Focus, Read turns its pages: the arrows, Page Up and Down, and Space (ADR 0536).
  const turns = (event: KeyboardEvent) => {
    if (event.key === 'Tab') wake();
    if (!frame.hasAttribute('data-focus') || event.defaultPrevented) return;
    const target = event.target as Element | null;
    // Escape leaves Focus, once nothing nearer (a menu, a dialog, a place, the bar) has used it.
    if (event.key === 'Escape' && !target?.closest('dialog, [role="menu"]')) {
      event.preventDefault();
      toggleFocus();
      return;
    }
    if (mode !== 'read' || place || over || event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      target?.closest('input, textarea, select, button, [contenteditable], dialog, [role="menu"]')
    )
      return;
    const forward = ['ArrowDown', 'ArrowRight', 'PageDown'].includes(event.key);
    const backward = ['ArrowUp', 'ArrowLeft', 'PageUp'].includes(event.key);
    const space = event.key === ' ';
    if (!forward && !backward && !space) return;
    event.preventDefault();
    const back = backward || (space && event.shiftKey);
    const step = Math.max(innerHeight - 80, innerHeight / 2);
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollBy({ top: back ? -step : step, behavior: still ? 'auto' : 'smooth' });
  };
  document.addEventListener('keydown', turns);

  // The work's look, chosen in the Look sheet (ADR 0553), with Undo.
  const chooseLook = async () => {
    const chosen = await askLook(book?.name ?? work.name, look, work.kind === 'edition');
    if (!chosen) return;
    const was = look;
    /** Keep `next`; what Read has to draw again for it, if anything, is returned to run. */
    const keep = async (next: Look) => {
      const before = look;
      look = await setLook(tenant, work.id, next);
      work.look = look;
      frame.dataset.look = look;
      // The Newspaper look sets the pieces on a grid of their own: Read is drawn again for it.
      return mode === 'read' && (look === 'newspaper') !== (before === 'newspaper')
        ? () => open(node, { mode: 'read', focus: null })
        : null;
    };
    let redraw: (() => Promise<void>) | null;
    try {
      redraw = await keep(chosen);
    } catch (error) {
      tell('error', error instanceof Error ? error.message : 'The look could not be changed.');
      return;
    }
    // Said, with Undo, once it is kept: Read drawn again for it follows, however long it takes.
    done(`Look: ${lookLabel(look)}`, async () => {
      await (await keep(was))?.();
    });
    await redraw?.();
  };

  // Print prints Read, and nothing else of the screen (ADR 0536); from Write, the page goes back to
  // Write once the browser has printed.
  const print = async () => {
    const was = mode;
    if (mode !== 'read' || place || over) await setMode('read');
    if (was === 'write')
      window.addEventListener('afterprint', () => void setMode('write'), { once: true });
    window.print();
  };

  more.addEventListener('click', async () => {
    // A part below the work is known by its row: opened before the rail is read, the menu waits
    // for it rather than leave out what the part offers.
    if (structured && !rail) await railRead;
    const part =
      mode === 'write' && !place && mounted ? mounted.menu() : { view: [], work: [], other: [] };
    const shift = mod() === '⌘' ? '⇧' : 'Shift';
    const items: MenuItem[] = [
      {
        label: frame.hasAttribute('data-focus') ? 'Leave focus' : 'Focus',
        icon: 'layout-write',
        keys: `${mod()} ${shift} F`,
        run: toggleFocus,
      },
      ...(mode === 'write' && !place && mounted
        ? [
            {
              label: 'Details',
              icon: 'layout-inspect',
              keys: `${mod()} Alt I`,
              run: details,
            },
          ]
        : []),
      ...part.view,
      { separator: true },
      {
        label: 'Find…',
        icon: 'search',
        keys: `${mod()} F`,
        run: () => void openOver('find', { query: selected() }),
      },
      {
        label: 'Replace…',
        keys: `${mod()} H`,
        run: () => void openOver('find', { replace: true }),
      },
      { label: 'History and compare…', icon: 'history', run: () => void openOver('history') },
      { separator: true },
      ...(hasSettings()
        ? [
            {
              // A Carrier's settings are its form and the writing it covers.
              label:
                (node === work.id ? work.kind : rail?.kind(node)) === 'carrier'
                  ? 'Form and covered writing…'
                  : 'Contents and numbering…',
              icon: 'list-numbered',
              run: () => void openSettings(),
            },
          ]
        : []),
      { label: 'Look…', icon: 'appearance', run: () => void chooseLook() },
      { label: 'Print…', keys: `${mod()} P`, run: () => void print() },
      {
        label: `Share “${book?.name ?? work.name}”…`,
        icon: 'visibility',
        run: () => void share(),
      },
      ...part.work,
      ...(book
        ? [{ label: 'Import an Edition…', icon: 'upload', run: () => void importEdition() }]
        : []),
      ...(work.kind === 'edition'
        ? [{ label: 'Review and reviewers', href: reviewAddress(tenant, work.id) }]
        : []),
      { separator: true },
      ...part.other,
      ...(node === work.id || book
        ? [
            {
              label: `Delete this ${kindWord}…`,
              icon: 'delete',
              danger: true,
              run: () => void deleteThis(),
            },
          ]
        : []),
    ];
    openMenu(more, items, { label: 'More for this work', sprite: SPRITE });
  });

  // An Edition's Writing archive comes in as this Book's newest Edition, which opens (ADR 0565).
  const importEdition = async () => {
    if (!book) return;
    const file = await chooseArchive();
    if (!file) return;
    try {
      await mounted?.leave();
      say(`Importing “${file.name}”…`);
      const made = await importArchive(tenant, file, book.id);
      rememberImport(made);
      location.assign(writingAddress(tenant, made.open_id));
    } catch (error) {
      const text = error instanceof Error ? error.message : 'The archive could not be imported.';
      say(text);
      shell?.toast({ kind: 'error', title: text });
    }
  };

  // The work's name in the head renames it, where the rail does not show it (ADR 0536): a book
  // renames the Book and, while they share it, its Edition.
  const renameWork = async () => {
    const was = book?.name ?? work.name;
    const name = await askTitle(
      `Name this ${kindWord}`,
      'Save',
      unnamed() ? '' : was,
      'It shows on Home, in Read and on the title page.',
    );
    if (!name || name === was) return;
    try {
      const together = !book || namedTogether(work, book);
      if (book) book.name = await renameEntry(tenant, book.id, name);
      if (together) work.name = await renameEntry(tenant, work.id, name);
      drawCrumb();
      remember();
      await refresh({ kind: 'key', key: 'crumb' });
      say(`Named “${name}”`);
    } catch (error) {
      tell(
        'error',
        error instanceof Error ? error.message : `The ${kindWord} could not be renamed.`,
      );
    }
  };
  crumb.addEventListener('click', () => void renameWork());

  // Deleting the work: what it takes is said first, and the parts in it are kept unless asked.
  const deleteThis = async () => {
    try {
      await mounted?.leave();
      const top = book ?? work;
      const takes = await whatDeleteTakes(tenant, top);
      const name = book?.name ?? work.name;
      const chosen = await askDelete({
        name,
        kind: kindWord,
        takes: book
          ? `“${name}” and its ${takes.editions === 1 ? 'edition' : `${takes.editions} editions`} are deleted.`
          : `“${name}” and its own text are deleted.`,
        parts: takes.parts,
      });
      if (!chosen) return;
      await deleteWork(tenant, top, chosen.withParts);
      location.assign(`/?${new URLSearchParams({ tenant })}`);
    } catch (error) {
      tell(
        'error',
        error instanceof Error ? error.message : `The ${kindWord} could not be deleted.`,
      );
    }
  };

  // In a place, the head's back arrow returns to the page, not out of the work (ADR 0536).
  back.addEventListener('click', (event) => {
    if (over) {
      event.preventDefault();
      closeOver();
      return;
    }
    if (!place) return;
    event.preventDefault();
    void open(node, { place: null, focus: { kind: 'key', key: 'more' } });
  });

  // A link to a part of this work opens it in place, with nothing reloaded (ADR 0536).
  frame.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('a[href]');
    if (!link || link === back || link.target || link.hasAttribute('download')) return;
    // A cross-reference to a part the work doesn't have leads nowhere (ADR 0568).
    if (link.getAttribute('href') === MISSING_PART) {
      event.preventDefault();
      return;
    }
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin) return;
    // A link within the page, as a footnote's, is the browser's to follow.
    if (url.pathname + url.search === location.pathname + location.search) return;
    const at = readAddress(url);
    const inWork = at.entry === work.id || rail?.rows.some((row) => row.id === at.entry);
    if (at.tenant !== tenant || !at.entry || !inWork) return;
    event.preventDefault();
    // A cross-reference opens its part where the reader is, in Write or in Read.
    const where = link.classList.contains('ls-part') ? mode : at.mode;
    void open(at.entry, { mode: where, place: at.outline ? 'settings' : null, hash: url.hash });
  });

  // The page's keys: Ctrl+E switches, Ctrl+/ the source, Ctrl+\ the rail, Ctrl+Alt+I Details, Ctrl+Shift+F focus.
  const keys = (event: KeyboardEvent) => {
    const command = event.ctrlKey || event.metaKey;
    if (!command) return;
    const key = event.key.toLowerCase();
    if (key === 'e' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void setMode(mode === 'write' ? 'read' : 'write');
    } else if (key === '\\') {
      event.preventDefault();
      toggleRail();
    } else if (event.altKey && (key === 'i' || event.code === 'KeyI')) {
      event.preventDefault();
      details();
    } else if (event.shiftKey && key === 'f') {
      event.preventDefault();
      toggleFocus();
    } else if (key === '/' && !event.shiftKey && !event.altKey && mode === 'write' && !place) {
      event.preventDefault();
      mounted?.source();
    } else if (key === 'p' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void print();
    } else if (!event.shiftKey && !event.altKey && (key === 'f' || key === 'h')) {
      // Find in the whole work, with the selected words; Replace puts the caret in Replace with.
      event.preventDefault();
      void openOver('find', { query: selected(), replace: key === 'h' });
    }
  };
  document.addEventListener('keydown', keys);

  // Ctrl+Z and Ctrl+Shift+Z are the page's, from the text or from anywhere on it (ADR 0540). A field
  // that is not one of the page's texts, as a name or a search, keeps its own undo.
  const ownField = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    if (target.closest('dialog')) return true;
    if (target.matches('input, select')) return true;
    // The title written in place undoes its own typing, and nothing else (writing.ts).
    if (target.closest('[data-page-title][contenteditable]'))
      return target.closest('[data-edited]') !== null;
    // A text area of a text block is the page's, as the Live editor's open paragraph.
    if (target.matches('textarea')) return !target.closest('[data-payload]');
    return (
      target instanceof HTMLElement && target.isContentEditable && !target.closest('[data-payload]')
    );
  };
  const undoKeys = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    if (ownField(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    void (key === 'y' || event.shiftKey ? redo() : undo());
  };
  // The browser's own Undo, from its menu or a phone's gesture, is the page's too.
  const undoInputs = (event: InputEvent) => {
    if (event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') return;
    if (ownField(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    void (event.inputType === 'historyRedo' ? redo() : undo());
  };
  window.addEventListener('keydown', undoKeys, true);
  window.addEventListener('beforeinput', undoInputs, true);

  window.addEventListener('popstate', () => {
    const at = readAddress(location);
    if (!at.entry) return;
    void open(at.entry, {
      mode: at.mode,
      push: false,
      place: at.outline ? 'settings' : null,
      focus: { kind: 'title' },
    });
  });

  // The old outline page is the work's page now; the address keeps its settings in reach.
  if (options.outline) place = 'settings';
  history.replaceState({ node, mode, place }, '', address() + location.hash);
  drawRail();
  await Promise.all([loadRail(), draw()]);
  if (options.outline && structured) toggleRail(true, false);
  remember();
  // A work just made on the shelf opens with the caret in its first text, ready to type (Q1).
  // (Drawn by draw(), which the compiler cannot see from here.)
  const part = mounted as Mounted | null;
  // A work an import just made says what was made, with Details for what was left out (ADR 0565).
  const imported = takeImport(options.entry);
  if (imported) {
    say(imported.title);
    shell?.toast({
      kind: 'ok',
      title: imported.title,
      ...(imported.details.length
        ? {
            action: {
              label: 'Details',
              run: () => showImportDetails(imported.title, imported.details),
            },
          }
        : {}),
    });
  }
  const first = takeFresh(options.entry) && mode === 'write' ? part?.texts()[0] : undefined;
  if (first) part?.select(first.payload, 0, 0);
  else if (!(location.hash && show(location.hash)) && !describeFocus(document.activeElement))
    restore(frame, { kind: 'title' });
}
