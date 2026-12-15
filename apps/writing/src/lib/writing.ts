import { accountPreferences, getAppLinks, showBell } from '@lorenzo/api-client';
import { bindShell, confirmDialog, openMenu } from '@lorenzo/app-shell';
import {
  type BlockItem,
  type BundleReceipt,
  type DraftPayload,
  type Information,
  renderAudienceControl,
  renderBundleEditor,
  sameBundle,
  saveInformationBundle,
} from '@lorenzo/information-editor';
import { createEditor, type Editor } from '@lorenzo/lorenzoscript-editor';
import {
  createEditor as createLiveEditor,
  type LiveEditor,
  segmentsOf,
} from '@lorenzo/lorenzoscript-semilive-editor';
import { modernAddress } from './addresses';
import {
  addAlternative,
  chooseAlternative,
  confirmRemoveAlternative,
  keepOnly,
  keepThisOne,
  removeAlternative,
  restoreAlternative,
  undoKeepThisOne,
} from './alternatives';
import { rememberAlternative } from './alternatives-pure';
import { client, fetchAllPages, LorenzoApiError, loadFile, unwrap } from './api';
import { isAuthConfigured, isAuthenticated, login, logout } from './auth';
import { groupedMenu } from './block-menu';
import {
  askDestination,
  askScene,
  askTitle,
  extractParts,
  moveBlock,
  splitAtCaret,
  undoSplit,
} from './blocks';
import { renameEntry } from './book';
import { bylineChip, CARRIES_BYLINES } from './bylines';
import {
  drawMarks,
  listThreads,
  newComment,
  openThread,
  readThreads,
  type Thread,
  targetOf,
} from './comments';
import {
  compositionScreen,
  editorOf,
  entityRead as entityOf,
  outlineOf,
  warmTelling,
  writingAddress,
} from './composition';
import { API_BASE_URL, BRANDING_CSS_URL } from './config';
import {
  linkPartHere,
  onWorkParts,
  partCompletions,
  partLabel,
  readParts,
  workParts,
} from './cross-references';
import {
  draftKey,
  forgetDrafts,
  readDraft,
  readDrafts,
  removeDraft,
  selectDraft,
  writeDraft,
} from './drafts';
import { cardOpenFor, closeEntryDialog } from './entry-dialog';
import { describeFocus, type FocusPlace, restore } from './focus-place';
import { historyPlace } from './history-place';
import {
  dropTo,
  elementOf,
  insetPlaces,
  nameFromWords,
  type OutlineElement,
  putBefore,
  standsBefore,
  stepTo,
} from './insets';
import { issueBeside } from './issue-words';
import { linkReview, partLinker } from './link-review';
import { countSources } from './manuscript-count';
import { exportControls } from './manuscript-export';
import { renderWithMentions } from './mentions';
import { pathToTop } from './outline-tree';
import { Refused, type TextAccess } from './page-history';
import { dropParagraph } from './paragraph-drop';
import { type PassageView, passageView } from './passage-view';
import {
  entryReaches,
  makePassage,
  paragraphsOf,
  readPassage,
  refusal,
  returnPassage,
  setPassageReaders,
  undoMakePassage,
  undoReturnPassage,
  whoCanSee,
} from './passages';
import { passageRun } from './passages-pure';
import { reviewAddress, reviewScreen } from './review';
import { showSceneCard } from './scene-card';
import { SCENE_DRAG, type SceneView, sceneView } from './scene-view';
import { selectionBar } from './selection-bar';
import { keep, sharedRead } from './shared-read';
import { shelf } from './shelf';
import {
  rememberBar,
  rememberLayout,
  rememberMarkup,
  savedBar,
  savedLayout,
  savedMarkup,
} from './shelf-list';
import { alternativeKeys, currentSlot, firstSlot, type SlotView, slotView } from './slot-view';
import { isPiece, slotChip } from './slots';
import {
  STYLE_LABELS,
  STYLES,
  type StyleName,
  styleLabel,
  styleOfBlock,
  styleTarget,
  withStyle,
} from './styles';
import { draftCount } from './word-count';
import { type Mounted, type PageHooks, pageCommands, readAddress, workPage } from './work-page';
import { writingDetails } from './writing-details';
import { writingSession } from './writing-session';
import { writingTimer } from './writing-timer';

const message = (error: unknown) =>
  error instanceof Error ? error.message : 'This could not be completed.';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(label: string, action: () => void) {
  const node = element('button', label, 'btn btn-secondary');
  node.type = 'button';

  node.addEventListener('click', action);
  return node;
}

const address = (tenant: string, entry?: string) =>
  `${entry ? '/write/' : '/'}?${new URLSearchParams({ tenant, ...(entry ? { entry } : {}) })}`;

const fingerprint = (payloads: DraftPayload[]) =>
  JSON.stringify(
    payloads.map((p) => {
      const { updated_at: _version, ...value } = p;
      return value;
    }),
  );

/** Every text on the page with its editor, so that a step of the history finds it after a redraw. */
const controls = new WeakMap<HTMLTextAreaElement, Editor>();

// A cross-reference shows its part's number: when the work's parts are read, or a part is moved
// or renamed, the texts that hold one are drawn again (ADR 0568).
onWorkParts(() => {
  for (const text of document.querySelectorAll<HTMLTextAreaElement>('textarea.editor-content'))
    if (text.value.includes('[[#')) void controls.get(text)?.refresh();
});

/** The text `payload` where it is on the page now, as the history reads and writes it (ADR 0540). */
function textOf(payload: string): TextAccess | null {
  // A text of the part, of a passage in it (ADR 0546), or of a Scene in it (ADR 0552).
  const id = CSS.escape(payload);
  const text = document.querySelector<HTMLTextAreaElement>(
    `[data-payload="${id}"] textarea.editor-content, [data-passage-payload="${id}"] textarea.editor-content, [data-scene-payload="${id}"] textarea.editor-content`,
  );
  const control = text && controls.get(text);
  if (!text || !control) return null;
  return {
    value: () => text.value,
    set: (value, caret) => {
      text.value = value;
      void control.refresh();
      text.dispatchEvent(new Event('input', { bubbles: true }));
      control.select(caret);
    },
  };
}

/** A Scene whose page opens next with its Details open: asked for from its card (ADR 0552). */
let detailsNext: string | null = null;
/** A new alternative, made just now: the caret goes into it once its text is on the page. */
let caretInto: string | null = null;
/** The Scene the caret was last in on the page, and how the page adds an alternative to it, for
 * the palette's "Add an alternative" (ADR 0566). */
let lastScene: string | null = null;
let addAlternativeHere: ((telling: string) => void) | null = null;

/** The parts mounted on the page, by id, as a step of their blocks reads and puts them back. */
const parts = new Map<string, { read(): DraftPayload[]; put(payloads: DraftPayload[]): void }>();

/** The blocks of a part by what a writer sees of them: their order, kind and text. */
const shapeOf = (payloads: DraftPayload[]) =>
  JSON.stringify(payloads.map((p) => [p.id, p.kind, p.kind === 'description' ? p.content : '']));

/** What a change to the blocks of a part did, by their ids, as its step is called. */
function blocksChange(before: DraftPayload[], after: DraftPayload[]): string {
  const kind = (list: DraftPayload[]) =>
    list.every((p) => p.kind === 'picture') ? 'Picture' : 'Text';
  const was = new Set(before.map((p) => p.id));
  const is = new Set(after.map((p) => p.id));
  const gone = before.filter((p) => !is.has(p.id));
  const added = after.filter((p) => !was.has(p.id));
  if (gone.length) return `${kind(gone)} removed`;
  if (added.length) return `${kind(added)} added`;
  return 'Block moved';
}

export async function start() {
  const host = document.querySelector<HTMLElement>('#writing');
  if (!host) return;
  const modern = modernAddress(location);
  if (modern) {
    location.replace(modern);
    return;
  }

  const shell = bindShell({
    themeKey: 'lorenzo:writing:theme',
    preferences: accountPreferences(client),

    onLogin: () => {
      sessionStorage.setItem('lorenzo:writing:return', location.pathname + location.search);
      void login();
    },

    onLogout: () => {
      void logout();
    },
  });

  // The palette, the keys and the apps sheet are the shell's (ADR 0494).
  shell?.palette({
    // The page's Undo is the first entry, named for the step it takes back (ADR 0540).
    commands: () => [
      ...pageCommands(),
      // For the Scene the caret was last in, while it is on the page (ADR 0566).
      ...(lastScene &&
      addAlternativeHere &&
      document.querySelector(`.work-scene[data-telling="${CSS.escape(lastScene)}"]`)
        ? [
            {
              id: 'writing.add-alternative',
              name: 'Add an alternative',
              keywords: ['alternatives', 'version', 'scene'],
              run: () => {
                if (lastScene) addAlternativeHere?.(lastScene);
              },
            },
          ]
        : []),
      // Only where a slot of alternatives is on the page: nothing is added unasked (ADR 0566).
      ...(document.querySelector('.work-slot[data-alternatives]')
        ? [
            {
              id: 'writing.next-alternative',
              name: 'Show the next alternative',
              keywords: ['alternatives', 'switch', 'version'],
              keys: alternativeKeys().next,
              run: () => (currentSlot() ?? firstSlot())?.step(1),
            },
            {
              id: 'writing.previous-alternative',
              name: 'Show the previous alternative',
              keywords: ['alternatives', 'switch', 'version'],
              keys: alternativeKeys().previous,
              run: () => (currentSlot() ?? firstSlot())?.step(-1),
            },
          ]
        : []),
      {
        // The block menu of the part being worked in, as its grip opens it (ADR 0536).
        id: 'writing.block-options',
        name: 'Block options',
        keywords: ['paragraph', 'move', 'make', 'split'],
        run: () =>
          document.querySelector<HTMLElement>('[data-payload][data-current] [data-grip]')?.click(),
      },
    ],
  });
  void getAppLinks(API_BASE_URL)
    .then((registry) => {
      shell?.accountLink(registry.apps.account_hub.url);
      shell?.apps(registry);
    })
    .catch(() => {});
  try {
    if (!isAuthConfigured() || !(await isAuthenticated())) {
      shell?.account({ state: 'signed-out' });
      shell?.status('Log in to begin writing.');
      return;
    }

    // The part the address names is read alongside who the writer is and their libraries, not
    // after them: its way up, its outline, its entry and its text (ADR 0556). A read the writer
    // may not make is refused and forgotten; the page reads it again, and says so, when it opens.
    const asked = new URLSearchParams(location.search);
    const askedTenant = asked.get('tenant');
    const askedEntry = asked.get('entry');
    if (askedTenant && askedEntry && !asked.get('review')) {
      void pathToTop(askedTenant, askedEntry).catch(() => {});
      warmPart(askedTenant, askedEntry);
    }
    const librariesRead = fetchAllPages(async (page) =>
      unwrap(
        await client.GET('/tenants', {
          params: { query: { page, size: 100 } },
        }),
      ),
    );
    librariesRead.catch(() => {});

    const me = await unwrap(await client.GET('/me'));

    const reviewParams = new URLSearchParams(location.search);
    const reviewTenant = reviewParams.get('tenant');
    const reviewEdition = reviewParams.get('review');
    if (reviewTenant && reviewEdition) {
      shell?.account({ state: 'signed-in', label: me.email ?? undefined });
      shell?.reveal();
      shell?.statusBar({ sync: 'synced', syncedAt: new Date() });
      await reviewScreen(host, reviewTenant, reviewEdition);
      return;
    }

    const libraries = (await librariesRead).filter((t) =>
      ['owner', 'orga', 'author'].includes(t.role),
    );

    shell?.account({ state: 'signed-in', label: me.email ?? undefined });
    shell?.reveal();
    shell?.statusBar({ sync: 'synced', syncedAt: new Date() });
    if (shell) {
      void getAppLinks(API_BASE_URL)
        .then((registry) => showBell(client, shell, registry.apps.account_hub?.url))
        .catch(() => {});
    }

    const params = new URLSearchParams(location.search);

    const tenant = params.get('tenant') ?? libraries[0]?.id;

    shell?.libraries(libraries, tenant ?? '', (id) => location.assign(address(id)));
    shell?.library(tenant ?? null);

    if (!tenant) {
      host.textContent = 'Choose an author role in a library or repository to begin writing.';
      return;
    }

    const entry = params.get('entry');

    if (entry) {
      // One page per work: Write, Read and the outline's settings are its states (ADR 0536).
      const at = readAddress(location);
      await workPage(host, {
        tenant,
        entry,
        mode: at.mode,
        outline: at.outline,
        shell,
        warm: (id) => warmPart(tenant, id),
        mount: async (body, id, page) => {
          try {
            return await manuscript(body, me.id, tenant, id, shell, page);
          } catch (error) {
            if (error instanceof LorenzoApiError && [401, 403, 404].includes(error.status))
              await forgetDrafts(draftKey(API_BASE_URL, me.id, tenant, id)).catch(() => {});
            throw error;
          }
        },
      });
      return;
    }

    await shelf(host, tenant);
  } catch (error) {
    host.textContent = message(error);
    shell?.status(message(error), 'error');
  }
}

// A part's first reads, shared (ADR 0536): what the rail starts under the pointer, the page then
// takes up instead of asking again, so a part opens as soon as it is chosen.
/** A Scene as its own page checks it: whether this writer may write in it. */
const sceneOf = (tenant: string, scene: string) =>
  sharedRead(`scene:${tenant}:${scene}`, async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/scenes/{scene_id}', {
        params: { path: { tenant_id: tenant, scene_id: scene } },
      }),
    ),
  );

/** Start the reads that opening the part `id` will make: for a telling written in its Scene's
 * text, the Scene's too, as soon as the telling says which. */
function warmPart(tenant: string, id: string, telling = false) {
  void outlineOf(tenant, id)
    .then((outline) => {
      if (outline.uses_scene_manuscript && outline.scene_id && !telling)
        warmPart(tenant, outline.scene_id, true);
      if (outline.kind === 'scene') void sceneOf(tenant, id).catch(() => {});
      // The Scenes told in it, each drawn in its place (ADR 0556).
      for (const element of outline.elements)
        if (element.kind === 'scene_telling') warmTelling(tenant, element.id);
    })
    .catch(() => {});
  void entityOf(tenant, id)
    .then(({ entity }) => {
      const text = entity.information.find((i) => i.type === 'manuscript');
      if (text) void editorOf(tenant, text.id).catch(() => {});
    })
    .catch(() => {});
}

/** A telling of a Scene in a work, which writes in the Scene's own text (ADR 0536). */
type Telling = { id: string; scene: string };

/** A thread chosen in Comments on another part, opened once that part is drawn (ADR 0567). */
let openingThread: string | null = null;

async function manuscript(
  host: HTMLElement,
  account: string,
  tenant: string,
  entry: string,
  shell: ReturnType<typeof bindShell>,
  page: PageHooks,
  telling?: Telling,
): Promise<Mounted | null> {
  // The part of the work the page shows: the telling, for a Scene told in it.
  const part = telling?.id ?? entry;
  const path = { tenant_id: tenant, entity_id: entry };

  // Read together: each is a round trip before the text can show. The text itself is asked for
  // as soon as the entry names it, alongside the outline, and a telling's Scene as soon as its
  // outline names it.
  warmPart(tenant, entry, Boolean(telling));
  const entityRead = entityOf(tenant, entry);
  const [{ entity, etag: entityEtag }, writingEntry] = await Promise.all([
    entityRead,
    outlineOf(tenant, entry),
  ]);
  if (writingEntry.joined) {
    await compositionScreen(host, tenant, entry, true, { embedded: true });
    const drafts = await readDrafts(draftKey(API_BASE_URL, account, tenant, entry)).catch(() => []);
    for (const saved of drafts) {
      const details = element('details');
      details.append(element('summary', 'Unsent draft before this join'));
      details.append(
        element(
          'p',
          'This local draft has not been applied to the joined manuscript. You can copy text from it.',
        ),
      );
      for (const payload of saved.draft.payloads) {
        if (payload.kind !== 'description') continue;
        const text = element('textarea');
        text.className = 'text-input';
        text.readOnly = true;
        text.value = payload.content;
        text.setAttribute('aria-label', 'Unsent draft text');
        details.append(text);
      }
      host.append(details);
    }
    return null;
  }
  // A telling that uses its Scene's text is written here, in the Scene's text: the page says it
  // is shared, and ⋯ makes it independent (the prototype's shared telling).
  if (writingEntry.uses_scene_manuscript && writingEntry.scene_id && !telling)
    return manuscript(host, account, tenant, writingEntry.scene_id, shell, page, {
      id: entry,
      scene: writingEntry.scene_id,
    });
  if (entity.kinds.includes('book')) {
    const book = await outlineOf(tenant, entry);
    const first = book.editions[0];
    if (!first) throw new Error('This Book has no Edition to open.');
    page.open(first.id);
    return null;
  }
  if (writingEntry.kind === 'scene') {
    const scene = await sceneOf(tenant, entry);
    if (!scene.can_manage)
      throw new LorenzoApiError('This manuscript is not available for editing.', 403);
  }
  // The name shown, and renamed, is the part's: a telling has its own.
  const own = telling ? await entityOf(tenant, telling.id) : { entity, etag: entityEtag };
  const scene = own.entity;

  let info = entity.information.find((i) => i.type === 'manuscript');

  if (!info)
    info = await unwrap(
      await client.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
        params: { path },
        body: {
          id: crypto.randomUUID(),
          title: 'Manuscript',
          type: 'manuscript',
          is_public: false,
          content: '',
          locale: 'en-US',
        },
      }),
    );

  const informationId = info.id;

  const infoPath = { tenant_id: tenant, information_id: informationId };

  const key = draftKey(API_BASE_URL, account, tenant, entry);

  const read = async () =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/information/{information_id}/editor', {
        params: { path: infoPath },
      }),
    );

  // Authorization precedes every local draft read, including reload and account changes.

  try {
    info = await editorOf(tenant, informationId);
  } catch (error) {
    if (error instanceof LorenzoApiError && [401, 403, 404].includes(error.status))
      await forgetDrafts(key);

    throw error;
  }

  let original: Information = info;

  let receipt: BundleReceipt = { id: info.id, information: info };

  let initial: DraftPayload[] = info.payloads;

  let localWarning = '';

  let recovered = false;

  let blocked = false;

  try {
    const draft = await readDraft(key);

    if (draft) {
      initial = draft.payloads;
      original = draft.original;
      receipt = draft.receipt;
      recovered = true;

      blocked = !sameBundle(receipt.information ?? original, info);
    }
  } catch {
    localWarning =
      'Browser recovery is unavailable. Keep this tab open until your changes are saved.';
  }

  const heading = element('h1', scene.name, 'work-title');
  heading.dataset.pageTitle = '';
  heading.tabIndex = -1;

  const status = element(
    'p',
    recovered ? 'Recovered your unsent draft from this browser.' : 'Saved',
    'caption',
  );

  status.setAttribute('role', 'status');
  status.setAttribute('aria-label', 'Save status');

  const warning = element('p', localWarning, 'caption');
  warning.setAttribute('role', 'alert');

  const conflicts = element('div', '', 'stack-tight');

  const area = element('div', '', 'stack');

  // The listeners of this part, which go with it when the page opens another (ADR 0536).
  const off = new AbortController();

  const exports = exportControls(tenant, entry, false, () => page.look());
  const details = element('details');
  details.append(element('summary', 'Details'));
  const worldDetails = element('div', '', 'stack-tight');
  details.append(worldDetails);
  if (writingEntry.kind === 'edition') {
    const review = element('a', 'Review and reviewers');
    review.href = reviewAddress(tenant, entry);
    details.append(review);
  }
  details.addEventListener('toggle', () => {
    if (details.open && !worldDetails.children.length)
      void writingDetails(
        worldDetails,
        tenant,
        part,
        undefined,
        () =>
          editor
            .read()
            .flatMap((payload) => (payload.kind === 'description' ? [payload.content] : [])),
        applyRepositoryUpdate,
      ).catch((error) => {
        worldDetails.textContent = message(error);
      });
  });

  const title = element('input', '', 'text-input');
  title.value = scene.name;
  title.maxLength = 300;
  title.setAttribute('aria-label', 'Draft title');

  let sceneVersion = own.etag;

  /** Rename the work: the title in its Details and the one in its head both come here. */
  const saveTitle = async (name: string) => {
    try {
      const result = await client.PATCH('/tenants/{tenant_id}/entities/{entity_id}', {
        params: {
          path: { tenant_id: tenant, entity_id: part },
          header: { 'if-match': sceneVersion },
        },
        body: { name: name.trim() || 'Untitled' },
      });

      const saved = await unwrap(result);
      sceneVersion = result.response.headers.get('etag') ?? '';
      heading.textContent = saved.name;
      title.value = saved.name;
      page.renamed(saved.name);
    } catch (error) {
      warning.textContent = message(error);
    }
  };

  const rename = button('Save title', () => {
    void saveTitle(title.value);
  });

  // The title is renamed where it is, as the prototype's is: Enter or leaving it keeps the new
  // name, Escape puts the old one back. Its name stays its words, not "Title".
  heading.contentEditable = 'plaintext-only';
  heading.spellcheck = true;
  heading.title = 'The title: type to rename';
  let named = scene.name;
  heading.addEventListener('focus', () => {
    named = heading.textContent ?? '';
  });
  // Typed in, the title undoes its own typing; untouched, Ctrl+Z is the page's (work-page.ts).
  heading.addEventListener('input', () => {
    heading.dataset.edited = '';
  });
  heading.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      heading.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      heading.textContent = named;
      heading.blur();
    }
  });
  heading.addEventListener('blur', () => {
    delete heading.dataset.edited;
    const typed = (heading.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!typed) heading.textContent = named;
    else if (typed !== named) {
      named = typed;
      void saveTitle(typed);
    }
  });

  details.append(
    title,
    rename,
    element(
      'p',
      'Unsent drafts stay in this browser for this account. Sign out on shared devices. The saved versions in History contain text and pictures, not earlier sharing settings.',
      'caption',
    ),

    renderAudienceControl({ client, tenantId: tenant, informationId }),
  );

  // The part's words: its own texts and those of the passages in it the writer reads (ADR 0546).
  const ownTexts = () => [
    ...editor.read().flatMap((p) => (p.kind === 'description' ? [p.content] : [])),
    ...[...passageViews.values()].flatMap((view) => view.texts().map((t) => t.content)),
    // And those of its Scenes, written on the page (ADR 0552), but not an alternative a slot
    // doesn't use: the count is of what Read shows (ADR 0566).
    ...[...sceneViews.values()]
      .filter((view) => !unusedHere(view.id))
      .flatMap((view) => view.texts().map((t) => t.content)),
  ];
  const count = draftCount(ownTexts, { tenant, id: entry, scope: 'direct' });
  const sessionGoal = writingSession(API_BASE_URL, account, tenant, ownTexts);
  count.element.append(sessionGoal.element);
  count.element.append(writingTimer(API_BASE_URL, account, tenant));
  // Details: a context helper, a right pane from 1200px and a sheet below it (ADR 0536). It is
  // closed until asked for (Ctrl+Alt+I, ⋯, or the word count in the status bar).
  const drawer = element('aside', '', 'side-drawer');
  drawer.id = 'side-views';
  drawer.setAttribute('aria-label', 'Details');
  drawer.dataset.part = part;
  // A part drawn again in place, as when a read answers otherwise (ADR 0556), keeps Details as the
  // writer left it: the drawer it replaces is still on the page until this one is.
  const before = host.querySelector<HTMLElement>(':scope > .work-frame > .side-drawer');
  drawer.dataset.open = String(before?.dataset.part === part && before.dataset.open === 'true');
  let openedFrom: HTMLElement | null = null;
  const showDetails = (open: boolean, focus?: HTMLElement | null) => {
    drawer.dataset.open = String(open);
    if (open) {
      openedFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      (focus ?? drawer.querySelector<HTMLElement>('summary, button, a[href], input'))?.focus();
    } else if (openedFrom?.isConnected) openedFrom.focus();
  };
  if (detailsNext === part) {
    detailsNext = null;
    requestAnimationFrame(() => showDetails(true));
  }
  const sideClose = button('Close Details', () => showDetails(false));
  sideClose.classList.add('side-close');
  drawer.append(sideClose, count.element, details, exports);
  drawer.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      showDetails(false);
    }
  });
  const wide = window.matchMedia('(min-width: 1200px)');
  const dock = () => {
    drawer.dataset.docked = String(wide.matches);
  };
  dock();
  wide.addEventListener('change', dock, { signal: off.signal });
  /** Hide everything but the text, or show it again. */
  const focusMode = () => {
    const active = !drawer.hidden;
    drawer.hidden = active;
    if (active) showDetails(false);
  };
  const main = element('div', '', 'stack work-text');
  // Save now is a context helper: it is there only while something waits to be saved (ADR 0536).
  const saveNow = button('Save now', () => void save());
  saveNow.className = 'btn btn-text';
  saveNow.hidden = true;
  const saveLine = element('div', '', 'work-save');
  saveLine.append(status, saveNow);
  // Under the title, as on paper: its number and its words (the prototype's meta line).
  const meta = element('p', '', 'work-meta');
  const metaWords = element('span', '');
  const number = page.number();
  if (number) meta.append(element('span', number), element('span', '·'), metaWords);
  else meta.append(metaWords);
  meta.lastElementChild?.previousElementSibling?.setAttribute('aria-hidden', 'true');
  // An issue's own number, before its words (ADR 0545).
  const issue =
    writingEntry.kind === 'edition'
      ? issueBeside(writingEntry.name, writingEntry.issue_number)
      : '';
  if (issue) {
    const dot = element('span', '·');
    dot.setAttribute('aria-hidden', 'true');
    meta.prepend(element('span', issue, 'work-issue'), dot);
  }
  // And who wrote it, in the world: a chip that opens the Byline menu (ADR 0564).
  const partOutline = telling ? await outlineOf(tenant, telling.id) : writingEntry;
  if (CARRIES_BYLINES.has(partOutline.kind)) {
    const dot = element('span', '·');
    dot.setAttribute('aria-hidden', 'true');
    meta.append(
      dot,
      bylineChip({
        tenant,
        part,
        work: partOutline.path[0]?.id ?? part,
        bylines: partOutline.bylines,
        done: (title, undo) => page.done(title, undo),
        failed: (text) => shell?.toast({ kind: 'error', title: text }),
      }),
    );
  }
  // And, for a piece of an issue, its place on the page (ADR 0544).
  const edition = partOutline.path.at(-1);
  if (edition && isPiece(partOutline.path)) {
    const dot = element('span', '·');
    dot.setAttribute('aria-hidden', 'true');
    meta.append(
      dot,
      slotChip({
        tenant,
        part,
        edition: edition.id,
        slot: partOutline.slot,
        done: (title, undo) => page.done(title, undo),
        failed: (text) => shell?.toast({ kind: 'error', title: text }),
      }),
    );
  }
  // A telling written in its Scene's text says so under its title (the prototype's shared line).
  const shared = element('p', '', 'work-shared');
  if (telling) {
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    mark.setAttribute('class', 'icon');
    mark.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', `${BRANDING_CSS_URL}/icons.svg#icon-kind-telling`);
    mark.append(use);
    shared.append(
      mark,
      element('span', 'Shared: edits here change every place that uses this Scene.'),
    );
  }
  main.append(heading, meta, ...(telling ? [shared] : []), saveLine, warning, conflicts, area);
  const frame = element('div', '', 'work-frame');
  frame.append(main, drawer);
  host.replaceChildren(frame);

  // What the status bar says of the save and of the length.
  const syncOf = (text: string) =>
    text.includes('changed elsewhere')
      ? 'conflict'
      : text.includes('Your draft is kept')
        ? 'offline'
        : text === 'Saved' || text.startsWith('Recovered')
          ? 'synced'
          : 'waiting';
  const waits = (text: string) =>
    text.includes('Save now') || text.includes('ready to save') || text.startsWith('Recovered');
  const tell = () => {
    const text = status.textContent ?? '';
    saveNow.hidden = !waits(text);
    shell?.statusBar({
      sync: syncOf(text),
      ...(syncOf(text) === 'synced' ? { syncedAt: new Date() } : {}),
    });
  };
  const watcher = new MutationObserver(tell);
  watcher.observe(status, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  tell();
  let lengthTimer: ReturnType<typeof setTimeout> | undefined;
  /** The part's length, said under its title and in the status bar: at once when the part is
   * drawn, and a moment after typing stops while it is written in. */
  const refreshCount = (now = false) => {
    count.refresh();
    clearTimeout(lengthTimer);
    const show = () => {
      const n = countSources(ownTexts());
      const words = `${n.toLocaleString()} ${n === 1 ? 'word' : 'words'}`;
      metaWords.textContent = words;
      page.counted(n);
      // The count is a part of the status bar that opens Count (ADR 0541).
      shell?.statusBar({
        parts: [
          {
            id: 'words',
            text: words,
            label: `${words}, open Count`,
            phone: true,
            onActivate: () =>
              showDetails(true, count.element.querySelector<HTMLElement>('button, summary, input')),
          },
        ],
      });
    };
    if (now) show();
    else lengthTimer = setTimeout(show, 400);
  };

  let layout = savedLayout();
  let markup = savedMarkup();
  let barOn = savedBar();
  const bar = selectionBar({
    sprite: `${BRANDING_CSS_URL}/icons.svg`,
    enabled: () => barOn,
    lookup: async (words) => {
      const found = await unwrap(
        await client.GET('/tenants/{tenant_id}/entities', {
          params: { path: { tenant_id: tenant }, query: { q: words, page: 1, size: 8 } },
        }),
      );
      return (
        found.items.find((entry) => entry.name.toLowerCase() === words.toLowerCase())?.name ?? null
      );
    },
  });
  main.append(bar.element);
  // The page's parts act on saved text, so a change in the editor is saved first (ADR 0494, W3).
  let selected: string[] = [];
  const job = (run: () => Promise<void>) => {
    warning.textContent = '';
    void run().catch((error: unknown) => {
      warning.textContent = message(error);
    });
  };
  const settle = async () => {
    for (let wait = 0; wait < 40 && (saving || dirty) && !blocked; wait++) {
      if (saving) await new Promise((resolve) => setTimeout(resolve, 150));
      else await save();
    }
    if (dirty || blocked || saving)
      throw new Error('Save your changes first, and settle any conflict, then try again.');
    // What was written in a passage is saved to the passage (ADR 0546), and in a Scene to the
    // text it reads (ADR 0552).
    await Promise.all(
      [...passageViews.values(), ...sceneViews.values()].map((view) => view.flush()),
    );
  };
  /** Where the text block `payload` is, with its neighbours, as the focus contract keeps it. */
  const placeOf = (payload: string | undefined): FocusPlace | null =>
    payload
      ? (describeFocus(host.querySelector(`[data-payload="${CSS.escape(payload)}"] textarea`)) ?? {
          kind: 'text',
          payload,
          start: 0,
          end: 0,
        })
      : null;
  const makeFrom = (ids: string[], kind: 'Chapter' | 'Scene') =>
    job(async () => {
      // The blocks it is made of are marked on the page while it is named.
      const marks = ids.flatMap(
        (id) => host.querySelector<HTMLElement>(`[data-payload="${CSS.escape(id)}"]`) ?? [],
      );
      // A Scene may go without a name, and without its title above its text (ADR 0552).
      const asked =
        kind === 'Scene'
          ? await askScene(marks)
          : await askTitle(`Name the new ${kind}`, `Make a ${kind}`, '', '', marks).then(
              (title) => title && { title, showsTitle: true },
            );
      if (!asked) return;
      const title =
        asked.title ||
        nameFromWords(
          editor
            .read()
            .filter((p) => ids.includes(p.id))
            .flatMap((p) => (p.kind === 'description' ? [p.content] : [])),
        );
      await settle();
      const operation = await extractParts(
        tenant,
        entry,
        await outlineOf(tenant, entry),
        ids,
        kind,
        title,
        asked.showsTitle,
      );
      // A Chapter takes its writing away: focus goes to what is left around it. A Scene stays in
      // its place, so focus stays in its text (ADRs 0539, 0552).
      await page.refresh(placeOf(ids[0]));
      // Undo checks that the texts are as the extraction left them (ADRs 0540, 0543).
      page.done(`${kind} “${title}” made`, () =>
        undoSplit(tenant, entry, operation, null, 'extractions'),
      );
    });
  const selection = element('div', '', 'row');
  selection.setAttribute('role', 'region');
  selection.setAttribute('aria-label', 'Selected blocks');
  selection.hidden = true;
  const selectionCount = element('span');
  selection.append(
    selectionCount,
    button('Make a Chapter', () => makeFrom(selected, 'Chapter')),
    button('Make a Scene', () => makeFrom(selected, 'Scene')),
    button('Who can see this…', () => {
      const ids = selected;
      makeWho(async () => ({ blocks: ids, splits: [] }), placeOf(ids[0]));
    }),
    button('Clear selection', () => editor.clearSelection()),
  );
  main.prepend(selection);

  // Restricted passages (ADR 0546): each drawn where the outline places it among the part's own
  // blocks, kept while the part is on the page, and saved on its own.
  const places = insetPlaces(writingEntry.elements);
  const passageViews = new Map<string, PassageView>();
  const viewOf = (id: string) => {
    let view = passageViews.get(id);
    if (!view) {
      view = passageView({
        tenant,
        id,
        sprite: `${BRANDING_CSS_URL}/icons.svg`,
        textEditor: (container, label, content) => {
          // Typing in it is a step of the page's history too (ADR 0540).
          const payload =
            container.closest<HTMLElement>('[data-passage-payload]')?.dataset.passagePayload;
          if (payload) known.set(payload, content);
          return textEditor(container, label, content, () => {
            if (view) whoOfPassage(view);
          });
        },
        onWho: (chosen) => whoOfPassage(chosen),
        onError: (said) => {
          warning.textContent = said;
        },
      });
      passageViews.set(id, view);
    }
    return view.element;
  };

  // Scenes (ADR 0552): each drawn in full where the outline places it among the part's own blocks,
  // edited there and saved to the text it reads; its grip moves it among the blocks.
  const sceneViews = new Map<string, SceneView>();
  // Slots of alternatives (ADR 0566): each drawn as the alternative it shows, with its counter.
  const slotViews = new Map<string, SlotView>();
  /** The slot on this page that the telling `id` is an alternative in, or null. */
  const slotOf = (id: string) => {
    for (const insets of places.values())
      for (const inset of insets)
        if (inset.kind === 'alternatives' && inset.alternatives.includes(id)) return inset;
    return null;
  };
  /** An alternative its slot doesn't use: Read doesn't show it, so the count leaves it out. */
  const unusedHere = (id: string) => {
    const slot = slotOf(id);
    return !!slot && slot.chosen !== id;
  };
  /** A slot as a part of the page that moves: its name is its first alternative's. */
  const slotPart = (slot: string) => ({
    id: slot,
    name: () => {
      const first = slotViews.get(slot)?.alternatives()[0];
      return (first && sceneViews.get(first)?.name()) || 'Alternatives';
    },
  });
  // A Scene moved, or taken out, shows so at once; the outline the server keeps gets the same move
  // in the order the writer made them, and a refusal puts the page back as the server has it
  // (ADR 0556). `outline` is the server's last answer: a move sends its version, and reads it
  // again only when the text was saved since.
  let outline = { version: writingEntry.version, ids: writingEntry.elements.map((e) => e.id) };
  let sending: Promise<void> = Promise.resolve();
  /** The part's own blocks with its Scenes and passages between them, as the page draws them. */
  const shownOrder = (): OutlineElement[] => [
    ...editor
      .read()
      .flatMap((p) => [...(places.get(p.id) ?? []).map(elementOf), { id: p.id, kind: 'payload' }]),
    ...(places.get(null) ?? []).map(elementOf),
  ];
  /** Draw the Scenes and passages where `order` has them, without reading or rebuilding. */
  const show = (order: readonly OutlineElement[]) => {
    places.clear();
    for (const [block, insets] of insetPlaces(order)) places.set(block, insets);
    editor.relayout();
  };
  const sameInsets = (order: readonly OutlineElement[]) =>
    JSON.stringify([...insetPlaces(order)]) === JSON.stringify([...places]);
  /** Send the outline `arrange` makes of the server's, after what was sent before it. A block it
   * `needs` that the last answer did not list was written since: the outline is read again. */
  const send = (
    arrange: (ids: string[]) => string[] | null,
    here: FocusPlace | null,
    needs: (string | null)[] = [],
  ) => {
    sending = sending.then(async () => {
      try {
        await settle();
        let now = outline;
        for (let tries = 0; ; tries++) {
          const stale = needs.some((x) => x !== null && !now.ids.includes(x));
          if (stale && tries === 0) {
            const read = await outlineOf(tenant, entry);
            now = { version: read.version, ids: read.elements.map((e) => e.id) };
            continue;
          }
          const next = arrange(now.ids);
          if (!next) return;
          const put = await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
            params: { path: { tenant_id: tenant, id: entry }, header: { 'if-match': now.version } },
            body: { elements: next },
          });
          if (put.response.status === 412 && tries === 0) {
            const read = await outlineOf(tenant, entry);
            now = { version: read.version, ids: read.elements.map((e) => e.id) };
            continue;
          }
          const answer = await unwrap(put);
          outline = { version: answer.version, ids: answer.elements.map((e) => e.id) };
          // What the server answered is what is kept: the part opened again shows it (ADR 0556).
          keep(`outline:${tenant}:${entry}`, answer);
          if (!alive) return;
          if (!sameInsets(answer.elements)) show(answer.elements);
          page.outlined();
          return;
        }
      } catch (error) {
        if (!alive) return;
        shell?.toast({ kind: 'error', title: message(error) });
        await page.refresh(here).catch(() => {});
      }
    });
    return sending;
  };
  /** Put the Scene `id` before `before` (last when null), on the page now and then on the server. */
  const putScene = (id: string, before: string | null) => {
    const next = putBefore(shownOrder(), id, before);
    if (!next) return false;
    show(next);
    void send(
      (ids) =>
        before !== null && !ids.includes(before)
          ? null
          : (putBefore(
              ids.map((x) => ({ id: x })),
              id,
              before,
            )?.map((x) => x.id) ?? null),
      { kind: 'key', key: `scene-${id}` },
      [before],
    );
    return true;
  };
  /** Move the Scene of `view` before `before`, as one step with Undo and Redo; focus stays on it. */
  const reorderScene = (
    view: { id: string; name(): string },
    before: string | null,
    said: string,
  ) => {
    warning.textContent = '';
    const back = standsBefore(shownOrder(), view.id);
    if (!putScene(view.id, before)) return;
    const here: FocusPlace = { kind: 'key', key: `scene-${view.id}` };
    restore(host, here);
    page.step({
      title: said,
      part,
      outline: true,
      undo: async () => {
        putScene(view.id, back);
        restore(host, here);
      },
      redo: async () => {
        putScene(view.id, before);
        restore(host, here);
      },
    });
  };
  const moveScene = (view: { id: string; name(): string }, step: -1 | 1) => {
    const to = stepTo(shownOrder(), view.id, step);
    if (to === undefined) {
      warning.textContent = step < 0 ? 'It is already first.' : 'It is already last.';
      return;
    }
    reorderScene(view, to, `Moved “${view.name()}” ${step < 0 ? 'up' : 'down'}`);
  };
  /** Take the Scene out of the page now, and its place here on the server; Undo puts it back. */
  const takeScene = (id: string) => {
    const order = shownOrder();
    if (!order.some((x) => x.id === id)) return;
    show(order.filter((x) => x.id !== id));
    void send((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : null), null);
  };
  const giveScene = (id: string, before: string | null) => {
    const order = shownOrder();
    if (order.some((x) => x.id === id)) return;
    const at = before === null ? order.length : order.findIndex((x) => x.id === before);
    order.splice(at < 0 ? order.length : at, 0, { id, kind: 'scene_telling' });
    show(order);
    void send(
      (ids) => {
        if (ids.includes(id)) return null;
        const next = [...ids];
        const place = before === null ? -1 : next.indexOf(before);
        next.splice(place < 0 ? next.length : place, 0, id);
        return next;
      },
      null,
      [before],
    );
  };
  const removeScene = (view: SceneView) => {
    warning.textContent = '';
    const back = standsBefore(shownOrder(), view.id);
    takeScene(view.id);
    // The telling and its notes stay; only its place here goes (ADR 0342).
    page.step({
      title: `Removed “${view.name()}” from here`,
      part,
      outline: true,
      undo: async () => giveScene(view.id, back),
      redo: async () => takeScene(view.id),
    });
  };
  /** A telling as it is now, for its version. */
  const tellingNow = async (id: string) =>
    unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
        params: { path: { tenant_id: tenant, id } },
      }),
    );
  const setSceneTitle = async (id: string, show: boolean) => {
    const now = await tellingNow(id);
    await unwrap(
      await client.PUT('/tenants/{tenant_id}/writing/tellings/{id}/title', {
        params: { path: { tenant_id: tenant, id }, header: { 'if-match': now.version } },
        body: { shows_title: show },
      }),
    );
  };
  /** Its title shown in the text, or not, as one step with Undo. */
  const showSceneTitle = async (view: SceneView, show: boolean) => {
    try {
      await setSceneTitle(view.id, show);
    } catch (error) {
      warning.textContent = message(error);
      throw error;
    }
    view.showTitle(show);
    page.done(
      show ? `Showing the title of “${view.name()}”` : `Hiding the title of “${view.name()}”`,
      () => setSceneTitle(view.id, !show),
      { kind: 'key', key: `scene-${view.id}` },
    );
  };
  /** This place of the Scene gets a text of its own, a copy of the Scene's as it is now. */
  const sceneIndependent = (view: SceneView) =>
    job(async () => {
      await settle();
      const now = await tellingNow(view.id);
      await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/tellings/{id}/independent', {
          params: { path: { tenant_id: tenant, id: view.id }, header: { 'if-match': now.version } },
        }),
      );
      await page.refresh({ kind: 'key', key: `scene-${view.id}` });
      page.done(`“${view.name()}” has a text of its own here now`);
    });
  const renameScene = (view: SceneView) =>
    void askTitle('Rename this Scene', 'Rename', view.name()).then((name) => {
      if (!name?.trim() || name.trim() === view.name()) return;
      job(async () => {
        const saved = await renameEntry(tenant, view.id, name);
        await page.refresh({ kind: 'key', key: `scene-${view.id}` });
        page.done(`Renamed to “${saved}”`);
      });
    });
  /** Its note in the margin chosen: its card, or, when that is open, the card closed. */
  const sceneCard = (anchor: HTMLElement, view: SceneView, takeFocus: boolean) => {
    if (cardOpenFor(anchor)) {
      closeEntryDialog();
      return;
    }
    void showSceneCard(anchor, {
      tenant,
      id: view.id,
      takeFocus,
      actions: {
        showTitle: (show) => showSceneTitle(view, show),
        makeIndependent: () => sceneIndependent(view),
        rename: () => renameScene(view),
        open: () => page.open(view.id),
        details: () => {
          detailsNext = view.id;
          page.open(view.id);
        },
        remove: () => {
          const slot = slotOf(view.id);
          const alternatives = slot && slotViews.get(slot.id);
          if (!slot) removeScene(view);
          else if (alternatives) removeAlternativeHere(alternatives, view.id);
        },
      },
    }).catch((error: unknown) => {
      warning.textContent = message(error);
    });
  };
  /** A new, empty alternative after the telling `telling`, shown with the caret in it; a slot is
   * made in its place when it isn't in one yet (ADR 0566). Undo takes it out again. */
  const addAlternativeTo = (telling: string) =>
    job(async () => {
      await settle();
      const slot = slotOf(telling);
      const count = slot?.alternatives.length ?? 1;
      const made = await addAlternative(
        tenant,
        telling,
        slot?.id ?? null,
        `Alternative ${count + 1}`,
      );
      rememberAlternative(tenant, made.slot, made.alternative);
      caretInto = made.alternative;
      await page.refresh({ kind: 'key', key: `scene-${made.alternative}` });
      page.done(
        `Added “Alternative ${count + 1}”`,
        slot
          ? // Its place in the slot goes; its Scene stays, as Remove leaves one.
            async () => {
              const now = await outlineOf(tenant, made.slot);
              await unwrap(
                await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/composition', {
                  params: {
                    path: { tenant_id: tenant, id: made.slot },
                    header: { 'if-match': now.version },
                  },
                  body: {
                    elements: now.elements.map((e) => e.id).filter((id) => id !== made.alternative),
                  },
                }),
              );
            }
          : // The slot it made goes, with the Scene that was there in its place again.
            async () => {
              await keepOnly(tenant, made.slot);
            },
        { kind: 'key', key: `scene-${telling}` },
      );
    });
  /** Readers get `telling` from now on: one step with Undo, which gives them the earlier one. */
  const useAlternative = (view: SlotView, telling: string) => {
    const was = view.chosen();
    if (!was || was === telling) return;
    const name = sceneViews.get(telling)?.name() ?? 'this alternative';
    const choose = async (to: string) => {
      const now = slotViews.get(view.id) ?? view;
      // Shown at once, then made on the server; a refusal puts the page back as it is there.
      const inset = slotOf(to);
      if (inset?.id === view.id) inset.chosen = to;
      now.update(now.alternatives(), to);
      refreshCount();
      try {
        await chooseAlternative(tenant, view.id, to);
      } catch (error) {
        await page.refresh(null).catch(() => {});
        throw error;
      }
      if (!alive) await page.refresh(null);
      page.outlined();
    };
    job(async () => {
      await choose(telling);
      page.step({
        title: `Readers now get “${name}”`,
        part,
        outline: true,
        undo: () => choose(was),
        redo: () => choose(telling),
      });
    });
  };
  /** `telling` leaves its slot, once a question names who still reads its Scene; Undo puts it
   * back where it was (ADR 0566). The used one stays: readers get it. */
  const removeAlternativeHere = (view: SlotView, telling: string) => {
    warning.textContent = '';
    if (telling === view.chosen()) {
      warning.textContent = 'Readers get this alternative. Use another one first, then remove it.';
      return;
    }
    const name = sceneViews.get(telling)?.name() ?? 'this alternative';
    job(async () => {
      await settle();
      if (!(await confirmRemoveAlternative(tenant, telling, name))) return;
      const before = await removeAlternative(tenant, view.id, telling);
      await page.refresh({ kind: 'key', key: `scene-${view.id}` });
      page.done(
        `Removed “${name}” from the alternatives`,
        async () => {
          await restoreAlternative(tenant, view.id, telling, before);
          // Shown again where it was, as the page draws the slot once more.
          const now = slotViews.get(view.id);
          if (now && !now.alternatives().includes(telling)) {
            const list = now.alternatives();
            const at = before === null ? -1 : list.indexOf(before);
            list.splice(at < 0 ? list.length : at, 0, telling);
            now.update(list, now.chosen());
          }
          now?.show(telling);
        },
        { kind: 'key', key: `scene-${view.id}` },
      );
    });
  };
  /** The slot goes, `telling` used in its place; the others leave the work, their Scenes stay.
   * Undo puts the slot back as it was, with the one used before (ADR 0566). */
  const keepThisOneHere = (view: SlotView, telling: string) => {
    warning.textContent = '';
    const name = sceneViews.get(telling)?.name() ?? 'this alternative';
    job(async () => {
      await settle();
      const kept = await keepThisOne(tenant, view.id, telling);
      await page.refresh({ kind: 'key', key: `scene-${telling}` });
      page.done(
        `Kept only “${name}”`,
        async () => {
          await undoKeepThisOne(tenant, view.id, kept);
          rememberAlternative(tenant, view.id, telling);
        },
        { kind: 'key', key: `scene-${view.id}` },
      );
    });
  };
  /** The menu of a slot: its counter's ⋯, and its alternatives' grips (ADR 0566). */
  const slotMenu = (anchor: HTMLElement, slot: string) => {
    const view = slotViews.get(slot);
    const shown = view?.shown();
    if (!view || !shown) return;
    const moving = slotPart(slot);
    const name = sceneViews.get(shown)?.name() ?? 'Scene';
    openMenu(
      anchor,
      [
        { label: 'Add an alternative', icon: 'add', run: () => addAlternativeTo(shown) },
        ...(shown !== view.chosen()
          ? [{ label: 'Use this one', icon: 'list-check', run: () => useAlternative(view, shown) }]
          : []),
        { separator: true as const },
        { label: 'Move up', icon: 'up', keys: 'Alt+↑', run: () => moveScene(moving, -1) },
        { label: 'Move down', icon: 'down', keys: 'Alt+↓', run: () => moveScene(moving, 1) },
        { separator: true as const },
        { label: 'Open the Scene', icon: 'kind-telling', run: () => page.open(shown) },
        { separator: true as const },
        {
          label: 'Keep only this one',
          icon: 'list-check',
          run: () => keepThisOneHere(view, shown),
        },
        // The used one can't go: readers get it.
        ...(shown !== view.chosen()
          ? [
              {
                label: 'Remove this alternative…',
                icon: 'unassign',
                danger: true,
                run: () => removeAlternativeHere(view, shown),
              },
            ]
          : []),
      ],
      { label: `Alternatives: “${name}”`, sprite: `${BRANDING_CSS_URL}/icons.svg` },
    );
  };
  const sceneMenu = (anchor: HTMLElement, view: SceneView) =>
    openMenu(
      anchor,
      [
        { label: 'Add an alternative', icon: 'add', run: () => addAlternativeTo(view.id) },
        { separator: true as const },
        { label: 'Move up', icon: 'up', keys: 'Alt+↑', run: () => moveScene(view, -1) },
        { label: 'Move down', icon: 'down', keys: 'Alt+↓', run: () => moveScene(view, 1) },
        { separator: true as const },
        { label: 'Open the Scene', icon: 'kind-telling', run: () => page.open(view.id) },
        { separator: true as const },
        { label: 'Remove from here', icon: 'unassign', danger: true, run: () => removeScene(view) },
      ],
      { label: `Scene “${view.name()}”`, sprite: `${BRANDING_CSS_URL}/icons.svg` },
    );
  const sceneOfPage = (id: string) => {
    let view = sceneViews.get(id);
    if (!view) {
      view = sceneView({
        tenant,
        id,
        sprite: `${BRANDING_CSS_URL}/icons.svg`,
        textEditor: (container, label, content) => {
          // Typing in it is a step of the page's history too (ADR 0540).
          const payload =
            container.closest<HTMLElement>('[data-scene-payload]')?.dataset.scenePayload;
          if (payload) known.set(payload, content);
          return textEditor(container, label, content, () => {
            warning.textContent =
              'Open the Scene to choose who can see a passage of it: its text is its own.';
          });
        },
        // An alternative's grip moves its slot, and opens its slot's menu (ADR 0566).
        drags: slotOf(id)?.id,
        onMenu: (anchor, scene) => {
          const slot = slotOf(scene.id);
          if (slot) slotMenu(anchor, slot.id);
          else sceneMenu(anchor, scene);
        },
        onCard: sceneCard,
        onMove: (scene, step) => {
          const slot = slotOf(scene.id);
          moveScene(slot ? slotPart(slot.id) : scene, step);
        },
        // Its words are the part's words too, once its texts are on the page.
        onRead: () => {
          refreshCount(true);
          const slot = slotOf(id);
          // Its slot's counter names it, now that its name is read.
          if (slot) slotViews.get(slot.id)?.update(slot.alternatives, slot.chosen);
          if (caretInto === id) {
            caretInto = null;
            // Its first text as the page draws it: the source, or formatted.
            [
              ...(view?.element.querySelectorAll<HTMLElement>(
                'textarea, [contenteditable="true"]',
              ) ?? []),
            ]
              .find((text) => text.getClientRects().length > 0)
              ?.focus();
          }
        },
        onError: (said) => {
          warning.textContent = said;
        },
      });
      sceneViews.set(id, view);
    }
    return view.element;
  };
  /** Where an Add between the blocks places what it adds: after the text block before it, or at
   * the end for the Add after the last (ADR 0552). */
  const gapAt = (anchor: HTMLElement) => {
    const blocks = [...host.querySelectorAll<HTMLElement>('.work-text [data-payload]')];
    const before = blocks.filter(
      (block) => block.compareDocumentPosition(anchor) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const last = before.at(-1)?.dataset.payload ?? null;
    return { after: before.length === blocks.length ? null : last };
  };
  const slotOfPage = (inset: { id: string; alternatives: string[]; chosen: string | null }) => {
    let view = slotViews.get(inset.id);
    if (!view) {
      view = slotView({
        tenant,
        id: inset.id,
        sprite: `${BRANDING_CSS_URL}/icons.svg`,
        alternatives: inset.alternatives,
        chosen: inset.chosen,
        scene: (telling) => sceneOfPage(telling),
        name: (telling) => sceneViews.get(telling)?.name() ?? 'Scene',
        onUse: (slot, telling) => useAlternative(slot, telling),
        onMenu: (anchor, slot) => slotMenu(anchor, slot.id),
      });
      slotViews.set(inset.id, view);
    } else view.update(inset.alternatives, inset.chosen);
    return view.element;
  };
  const insetsBefore = (block: string | null) =>
    (places.get(block) ?? []).map((place) =>
      place.kind === 'passage'
        ? viewOf(place.id)
        : place.kind === 'alternatives'
          ? slotOfPage(place)
          : sceneOfPage(place.id),
    );
  /** A Scene's grip dropped before or after a block or another Scene: it moves there. */
  const sceneDrop = (event: DragEvent, commit: boolean) => {
    if (!event.dataTransfer?.types.includes(SCENE_DRAG)) return;
    const at = event.target as Element | null;
    // An alternative stands in its slot's place: a drop on it is a drop on the slot (ADR 0566).
    const over =
      at?.closest<HTMLElement>('.work-slot') ??
      at?.closest<HTMLElement>('.work-text [data-payload], .work-scene, .work-passage');
    for (const marked of host.querySelectorAll<HTMLElement>(
      '.work-scene[data-drop], .work-passage[data-drop], .work-slot[data-drop], [data-payload][data-drop]',
    ))
      delete marked.dataset.drop;
    if (!over) return;
    const target =
      over.dataset.slot ?? over.dataset.payload ?? over.dataset.telling ?? over.dataset.passage;
    if (!target) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const box = over.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    if (!commit) {
      over.dataset.drop = after ? 'after' : 'before';
      return;
    }
    const dragged = event.dataTransfer.getData(SCENE_DRAG);
    const view = slotViews.has(dragged) ? slotPart(dragged) : sceneViews.get(dragged);
    if (!view) return;
    const to = dropTo(shownOrder(), dragged, target, after);
    if (to !== undefined) reorderScene(view, to, `Moved “${view.name()}”`);
  };
  host.addEventListener('dragover', (event) => sceneDrop(event, false), { signal: off.signal });
  host.addEventListener('drop', (event) => sceneDrop(event, true), { signal: off.signal });
  addAlternativeHere = addAlternativeTo;
  host.addEventListener(
    'focusin',
    (event) => {
      const scene = (event.target as Element | null)?.closest<HTMLElement>('.work-scene');
      if (scene?.dataset.telling) lastScene = scene.dataset.telling;
    },
    { signal: off.signal },
  );
  const workReaders = () =>
    readPassage(tenant, informationId)
      .then((found) => found.readers)
      .catch(() => null);

  const partName = () => (heading.textContent ?? '').trim() || 'this part';

  // Comments on the part and the Scenes told in it (ADR 0567): read with the page, and again
  // after each change; a mark beside each block they are on, in the margin.
  let threads: Thread[] = [];
  const commentOptions = {
    tenant,
    changed: () => loadComments(),
    anchorOf: (thread: Thread) => markOf(thread) ?? heading,
    failed: (title: string) => shell?.toast({ kind: 'error', title }),
  };
  const openComment = (thread: Thread, anchor: HTMLElement) =>
    openThread(anchor, thread, commentOptions);
  const drawComments = () => {
    if (alive) drawMarks(area, threads, openComment);
  };
  const loadComments = async () => {
    try {
      threads = await readThreads(tenant, part);
    } catch {
      // Comments are read again with the next change; the text never waits for them.
      return threads;
    }
    drawComments();
    // A thread chosen in Comments on another part opens here, once its part is drawn.
    const waiting = threads.find((t) => t.id === openingThread);
    openingThread = null;
    if (waiting && alive) openComment(waiting, markOf(waiting) ?? heading);
    return threads;
  };
  const markOf = (thread: Thread) => {
    if (!thread.payload_id) return null;
    const id = CSS.escape(thread.payload_id);
    return area.querySelector<HTMLElement>(
      `[data-payload="${id}"] > .comment-mark, [data-passage-payload="${id}"] > .comment-mark, [data-scene-payload="${id}"] > .comment-mark`,
    );
  };
  // A Scene's text and a passage's are drawn after the part's: a block that has threads and no
  // mark yet gets its mark then.
  const unmarked = () =>
    threads.some((t) => {
      if (t.resolved || !t.payload_id) return false;
      const id = CSS.escape(t.payload_id);
      const block = area.querySelector(
        `[data-payload="${id}"], [data-passage-payload="${id}"], [data-scene-payload="${id}"]`,
      );
      return block !== null && !block.querySelector(':scope > .comment-mark');
    });
  const markWatcher = new MutationObserver(() => {
    if (unmarked()) drawComments();
  });
  markWatcher.observe(area, { childList: true, subtree: true });
  const commentOn = (anchor: HTMLElement, target: ReturnType<typeof targetOf>) =>
    newComment(anchor, target, commentOptions);
  // Every thread of the part and the parts below it, each with the name of its part. One on a part
  // drawn on this page opens here; one on a part below opens that part, then its card.
  const showComments = async () => {
    const names = new Map<string, string>([
      [part, partName()],
      ...[...sceneViews.values()].map((v) => [v.id, v.name()] as const),
    ]);
    await Promise.all(
      [...new Set(threads.map((t) => t.entry_id))]
        .filter((id) => !names.has(id))
        .map((id) =>
          entityOf(tenant, id)
            .then(({ entity }) => names.set(id, entity.name))
            .catch(() => {}),
        ),
    );
    listThreads(threads, names, (thread) => {
      if (thread.entry_id === part || sceneViews.has(thread.entry_id))
        openComment(thread, markOf(thread) ?? heading);
      else {
        openingThread = thread.id;
        page.open(thread.entry_id);
      }
    });
  };
  const commentHere = () => {
    // From the text the caret was last in, on the words selected there, or else on the part.
    const text = lastText?.isConnected ? lastText : null;
    const block = text?.closest<HTMLElement>(
      '[data-payload], [data-passage-payload], [data-scene-payload]',
    );
    if (text && block)
      commentOn(
        block,
        targetOf(text, part, text.value.slice(text.selectionStart, text.selectionEnd)),
      );
    else commentOn(heading, { entry: part, payload: null, quote: null });
  };
  let lastText: HTMLTextAreaElement | null = null;
  area.addEventListener('focusin', (event) => {
    if (event.target instanceof HTMLTextAreaElement) lastText = event.target;
  });

  /** "Who can see this…" on blocks: they become a passage in their place, with the readers chosen.
   * `blocks` makes the blocks first when they are paragraphs of a text, and answers the splits. */
  const makeWho = (
    blocks: () => Promise<{ blocks: string[]; splits: string[] }>,
    at: FocusPlace | null,
  ) =>
    job(async () => {
      const choice = await whoCanSee({
        tenant,
        part: partName(),
        current: null,
        workReaders: await workReaders(),
      });
      if (choice.kind !== 'readers') return;
      await settle();
      const made = await blocks();
      const undoSplits = async () => {
        for (const split of [...made.splits].reverse()) await undoSplit(tenant, entry, split, null);
      };
      let operation: string;
      let passage: string;
      try {
        const outline = await outlineOf(tenant, entry);
        const run = passageRun(outline.elements, made.blocks);
        if (!run)
          throw new Error(
            'Choose blocks that follow one another, with no Chapter, Scene or passage between them.',
          );
        ({ operation, passage } = await makePassage(tenant, entry, outline.version, run));
      } catch (error) {
        // The paragraphs made blocks for this go back together.
        await undoSplits().catch(() => {});
        await page.refresh(at);
        throw new Error(refusal(error));
      }
      const { entity_ids, player_ids } = choice.readers;
      if (entity_ids.length || player_ids.length) {
        await setPassageReaders(tenant, passage, choice.readers);
        // Its readers read the entry's name too, and nothing else of its text (ADR 0546).
        await entryReaches(tenant, entry, { work: informationId });
      }
      await page.refresh(at);
      page.done(
        `Passage made: ${choice.words} can see it`,
        async () => {
          await undoMakePassage(tenant, entry, operation);
          await entryReaches(tenant, entry, { work: informationId, dropped: choice.readers });
          await undoSplits();
        },
        at,
      );
    });

  /** "Who can see this…" on a passage: other readers, or everyone who reads the work, which
   * returns its text to the work in place. */
  const whoOfPassage = (view: PassageView) =>
    job(async () => {
      const current = view.readers() ?? (await readPassage(tenant, view.id));
      const choice = await whoCanSee({
        tenant,
        part: partName(),
        current,
        workReaders: await workReaders(),
      });
      if (choice.kind === 'cancel') return;
      await settle();
      if (choice.kind === 'work') {
        const outline = await outlineOf(tenant, entry);
        const operation = await returnPassage(tenant, entry, outline.version, view.id);
        await entryReaches(tenant, entry, { work: informationId, dropped: current.readers });
        await page.refresh(null);
        page.done('Passage returned to the work', async () => {
          await undoReturnPassage(tenant, entry, operation);
          await entryReaches(tenant, entry, { work: informationId });
        });
        return;
      }
      const before = current.readers;
      await setPassageReaders(tenant, view.id, choice.readers);
      await entryReaches(tenant, entry, { work: informationId, dropped: before });
      await view.reread();
      page.done(`Now ${choice.words} can see the passage`, async () => {
        await setPassageReaders(tenant, view.id, before);
        await entryReaches(tenant, entry, { work: informationId, dropped: choice.readers });
        await view.reread().catch(() => {});
      });
    });

  let editor: ReturnType<typeof renderBundleEditor>;

  let timer: ReturnType<typeof setTimeout> | undefined;

  let dirty = recovered,
    saving = false,
    alive = true,
    persisted = !localWarning;

  let serial = Promise.resolve();

  let observed = fingerprint(initial);

  // Typing and the part's own blocks are steps of the page's one history (ADR 0540): each text as
  // the history last saw it, and the blocks as they were before the latest change.
  const steps = page.history;
  const known = new Map<string, string>();
  let blocks: DraftPayload[] = [];
  const resync = () => {
    const read = editor.read();
    known.clear();
    for (const p of read) if (p.kind === 'description') known.set(p.id, p.content);
    for (const view of [...passageViews.values(), ...sceneViews.values()])
      for (const t of view.texts()) known.set(t.payload, t.content);
    blocks = structuredClone(read);
  };
  /** Put the blocks `to` on the page, if they are still `from`; refuses when they are not. */
  const putBlocks = async (from: DraftPayload[], to: DraftPayload[]) => {
    const shown = parts.get(part);
    if (!shown || shapeOf(shown.read()) !== shapeOf(from)) throw new Refused();
    // The blocks as `to` has them, each kept as it is now where it is still there (its saved
    // version is the one the next save checks against), with the text `to` gives it.
    const now = shown.read();
    shown.put(
      structuredClone(
        to.map((p) => {
          const kept = now.find((c) => c.id === p.id);
          if (!kept) return p;
          return kept.kind === 'description' && p.kind === 'description'
            ? { ...kept, content: p.content }
            : kept;
        }),
      ),
    );
    // Focus goes to the first block that is not where it was.
    const moved =
      to.find((p, i) => from[i]?.id !== p.id) ?? from.find((p, i) => to[i]?.id !== p.id);
    const target = to.some((p) => p.id === moved?.id) ? moved : to[0];
    if (target) restore(host, { kind: 'text', payload: target.id, start: 0, end: 0 });
  };
  const blockStep = (title: string, before: DraftPayload[], after: DraftPayload[]) =>
    page.step({
      title,
      part,
      undo: () => putBlocks(after, before),
      redo: () => putBlocks(before, after),
    });
  /** A block moved, was added or was removed: one step, with Undo and Redo. */
  const noteBlocks = (read: DraftPayload[]) => {
    const ids = (list: DraftPayload[]) => list.map((p) => p.id).join(' ');
    const before = blocks;
    blocks = structuredClone(read);
    if (ids(read) === ids(before) || steps.applying()) return;
    blockStep(blocksChange(before, read), before, structuredClone(read));
  };

  /** A saved version loaded whole, as the page's draft: one step (RFC 0058 M13). */
  const loadVersion = (payloads: DraftPayload[], title: string) => {
    const before = structuredClone(editor.read());
    steps.silent(() => self.put(structuredClone(payloads)));
    blockStep(title, before, structuredClone(editor.read()));
  };

  /** Texts put back from an older version, as one step that checks each text before it undoes. */
  const restoreTexts = (
    changes: { payload: string; text: string; caret?: number }[],
    title: string,
  ) => {
    const list = changes.map((c) => ({
      payload: c.payload,
      from: textOf(c.payload)?.value() ?? '',
      to: c.text,
      caret: c.caret,
    }));
    const put = (back: boolean) => {
      for (const c of list)
        if (textOf(c.payload)?.value() !== (back ? c.to : c.from)) throw new Refused();
      // The text with the caret last, so that it is the one written in.
      for (const c of [...list].sort(
        (a, b) => Number(a.caret !== undefined) - Number(b.caret !== undefined),
      ))
        textOf(c.payload)?.set(back ? c.from : c.to, back ? 0 : (c.caret ?? 0));
    };
    steps.silent(() => put(false));
    page.step({
      title,
      part,
      undo: async () => put(true),
      redo: async () => put(false),
    });
  };

  const persist = () => {
    persisted = false;

    const draft = structuredClone({ original, receipt, payloads: editor.read() });

    const captured = fingerprint(draft.payloads);
    serial = serial
      .then(async () => {
        await writeDraft(key, draft);
        persisted = captured === fingerprint(editor.read());
      })
      .catch(() => {
        persisted = false;
        warning.textContent =
          'Browser recovery is unavailable. Keep this tab open until your changes are saved.';
      });
    return serial;
  };

  /** The formatted editors of the texts on the page, by their text areas. */
  const lives = new Map<HTMLTextAreaElement, LiveEditor>();

  /**
   * Formatted, the grip stands beside one paragraph (the prototype's block), and its Move up and
   * Move down move that paragraph within its text. At the first or last paragraph they move the
   * whole text, as Alt and the arrows do.
   */
  const paragraphMoves = (anchor: HTMLElement, items: BlockItem[]): BlockItem[] => {
    const part = anchor.closest<HTMLElement>('[data-payload]');
    const text = part?.querySelector<HTMLTextAreaElement>('textarea.editor-content');
    const live = text ? lives.get(text) : undefined;
    const at = part?.dataset.gripIndex;
    const block = at ? part?.querySelector<HTMLElement>(`.ls-block[data-index="${at}"]`) : null;
    if (!live || !block) return items;
    return items.map((item) => {
      if (item.label !== 'Move up' && item.label !== 'Move down') return item;
      const by = item.label === 'Move up' ? -1 : 1;
      const near = by < 0 ? block.previousElementSibling : block.nextElementSibling;
      return {
        ...item,
        disabled: !near && item.disabled,
        run: () => {
          if (!live.moveBlock(Number(at), by)) item.run();
        },
      };
    });
  };

  /**
   * "Style…" of the grip's block (ADR 0553): formatted, the paragraph the grip stands beside; in
   * Source, the whole text. A second menu lists Plain and the six styles, the one in use checked,
   * and choosing one is one edit of the text, with Undo.
   */
  const styleItems = (anchor: HTMLElement): BlockItem[] => {
    const part = anchor.closest<HTMLElement>('[data-payload]');
    const payload = part?.dataset.payload;
    const text = part?.querySelector<HTMLTextAreaElement>('textarea.editor-content');
    if (!part || !payload || !text || !textOf(payload)) return [];
    const live = lives.has(text);
    const grip = part.dataset.gripIndex;
    // Formatted, the paragraph the grip stands beside, else the one the caret is in.
    const target = () => {
      const spans = segmentsOf(text.value);
      if (!live) return styleTarget(spans);
      const caret = text.selectionStart;
      const index = grip
        ? Number(grip)
        : spans.findIndex((s) => s.type !== 'definition' && s.from <= caret && caret <= s.to);
      return styleTarget(spans, Math.max(0, index));
    };
    const found = target();
    if (!found) return [];
    const choose = (style: StyleName | null) => {
      const seg = target();
      if (!seg || styleOfBlock(seg) === style) return;
      const made = withStyle(text.value, seg, style);
      restoreTexts(
        [{ payload, text: made.text, caret: made.caret }],
        `Style: ${styleLabel(style)}`,
      );
    };
    return [
      {
        label: 'Style…',
        group: 'Make',
        run: () => {
          const current = styleOfBlock(found);
          openMenu(
            anchor,
            [null, ...STYLES.map((s) => s.name)].map((style) => ({
              label: styleLabel(style),
              checked: style === current,
              run: () => choose(style),
            })),
            { label: 'Style', sprite: `${BRANDING_CSS_URL}/icons.svg` },
          );
        },
      },
    ];
  };

  /** Stand the grip beside the paragraph under the pointer, or the one written in. */
  const gripBeside = (target: EventTarget | null) => {
    const block = target instanceof Element ? target.closest<HTMLElement>('.ls-block') : null;
    const part = block?.closest<HTMLElement>('[data-payload]');
    if (!block || !part || part.dataset.gripIndex === block.dataset.index) return;
    const top = block.getBoundingClientRect().top - part.getBoundingClientRect().top;
    part.style.setProperty('--grip-top', `${Math.round(top)}px`);
    part.dataset.gripIndex = block.dataset.index ?? '';
  };
  /**
   * Formatted, a grip dragged from beside one of several paragraphs moves that paragraph: before
   * or after the paragraph under the pointer, in its own text or another (the prototype's drag
   * and drop of blocks). One step undoes it. Otherwise, and in Source, the whole part moves.
   */
  const dropParagraphOn = (from: string, event: DragEvent, commit: boolean) => {
    const part = area.querySelector<HTMLElement>(`[data-payload="${CSS.escape(from)}"]`);
    const text = part?.querySelector<HTMLTextAreaElement>('textarea.editor-content');
    const at = part?.dataset.gripIndex;
    if (!part || !text || !lives.has(text) || !at) return 'part';
    const spans = segmentsOf(text.value);
    const own = spans[Number(at)];
    if (!own || spans.filter((s) => s.type !== 'definition').length < 2) return 'part';
    const over = (event.target as Element | null)?.closest<HTMLElement>('.ls-block');
    const into = over?.closest<HTMLElement>('[data-payload]');
    const other = into?.querySelector<HTMLTextAreaElement>('textarea.editor-content');
    if (!over || !into || !other || over.closest('[data-passage-payload]')) return null;
    const box = over.getBoundingClientRect();
    const after = event.clientY > box.top + box.height / 2;
    if (!commit) {
      over.dataset.drop = after ? 'after' : 'before';
      return 'own';
    }
    const to = Number(over.dataset.index);
    const target = other === text ? null : { source: other.value, spans: segmentsOf(other.value) };
    const moved = dropParagraph(text.value, spans, Number(at), target, to, after);
    const goes = into.dataset.payload;
    if (!moved || !goes) return 'own';
    restoreTexts(
      moved.target === null
        ? [{ payload: from, text: moved.source, caret: moved.caret }]
        : [
            { payload: from, text: moved.source },
            { payload: goes, text: moved.target, caret: moved.caret },
          ],
      'Paragraph moved',
    );
    return 'own';
  };
  area.addEventListener('pointerover', (event) => gripBeside(event.target));
  area.addEventListener('focusin', (event) => gripBeside(event.target));

  // A note's number opens the note under its paragraph, and closes it again (the prototype's
  // footnotes); the notes are all at the end of the chapter in Read.
  area.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element).closest<HTMLAnchorElement>('.ls-fnref a');
      const block = link?.closest<HTMLElement>('.ls-block:not(.ls-block-open)');
      if (!link || !block) return;
      event.preventDefault();
      event.stopPropagation();
      const open = !block.hasAttribute('data-notes-open');
      block.toggleAttribute('data-notes-open', open);
      for (const ref of block.querySelectorAll('.ls-fnref a'))
        ref.setAttribute('aria-expanded', String(open));
    },
    true,
  );

  /** A text of the page, written formatted or as its source, with the page's formatting bar.
   * `who` is "Who can see this…" for a passage's text; a block's own makes a passage of the
   * paragraphs selected in it. */
  function textEditor(container: HTMLElement, label: string, content: string, who?: () => void) {
    const text = element('textarea');
    text.value = content;
    text.id = crypto.randomUUID();
    text.rows = 20;

    const caption = element('label', label, 'field-label');
    caption.htmlFor = text.id;
    container.append(caption, text);

    // One set of options for both layouts: formatted and Source differ in the import only.
    const control = (layout === 'live' ? createLiveEditor : createEditor)({
      textarea: text,
      reviewEntitySelection: () => review.open(),
      // After `[[#`, the parts of the work, by number and title (ADR 0568); else entries' names.
      completeNames: async (q) =>
        q.startsWith('#')
          ? await readParts().then(() => partCompletions(q))
          : (
              await unwrap(
                await client.GET('/tenants/{tenant_id}/entities', {
                  params: { path: { tenant_id: tenant }, query: { q, page: 1, size: 8 } },
                }),
              )
            ).items.map((entry) => entry.name),
      highlight: true,
      pasteFromWord: true,
      // Find and replace is the page's, over the whole work (RFC 0058 M15).
      findReplace: false,
      layout: 'tabs',
      // No toolbar row: the page's formatting bar appears over a selection (ADR 0537).
      toolbar: [],

      // Mentions are links to their entries, which open the entry's card (ADR 0536).
      render: (source) => renderWithMentions(tenant, source, entry),
      markup,
      // A block in a named style shows its label, its two lines out of sight (ADR 0553).
      styles: STYLE_LABELS,
    });

    controls.set(text, control);
    if ('moveBlock' in control) lives.set(text, control as LiveEditor);
    // "This is…": the selected words become a link, said in a toast (the prototype's).
    const review = linkReview(tenant, text, control, {
      linked: (title) => shell?.toast({ kind: 'ok', title }),
    });
    // "Link to a part…": the words, a cross-reference to a part of the work (ADR 0568).
    const toPart = partLinker(
      text,
      control,
      () => workParts().map((p) => ({ id: p.id, label: partLabel(p) })),
      { linked: (title) => shell?.toast({ kind: 'ok', title }) },
    );
    text.addEventListener('focus', () => linkPartHere(() => toPart.open()));

    // The page's one formatting bar works on this text while it is being written (ADR 0537).
    const forget = bar.add({
      root: container,
      text,
      control,
      thisIs: () => review.open(),
      comment: () =>
        commentOn(
          container,
          targetOf(container, part, text.value.slice(text.selectionStart, text.selectionEnd)),
        ),
      linkPart: () => toPart.open(),
      whoCanSee:
        who ??
        (() => {
          const block = container.closest<HTMLElement>('[data-payload]')?.dataset.payload;
          if (!block) return;
          const [start, end] = [text.selectionStart, text.selectionEnd];
          const whole = text.value;
          makeWho(async () => {
            const made = await paragraphsOf(tenant, entry, block, whole, start, end);
            return { blocks: [made.block], splits: made.splits };
          }, placeOf(block));
        }),
    });

    return {
      value: () => text.value,
      focus: () => text.focus(),
      caret: () => text.selectionStart,
      destroy: () => {
        forget();
        control.destroy();
      },
    };
  }

  // The layout the passages' texts were drawn in: they are drawn again when it changes.
  let passageLayout = `${layout} ${markup}`;
  function mount(payloads: DraftPayload[]) {
    editor?.destroy();
    lives.clear();
    if (passageLayout !== `${layout} ${markup}`) {
      passageLayout = `${layout} ${markup}`;
      for (const view of [...passageViews.values(), ...sceneViews.values()]) view.remount();
    }

    editor = renderBundleEditor({
      initial: payloads,
      content: '',
      textLabel: 'Manuscript',
      loadFile,
      blocks: {
        // The parts below this one, listed after its text and before the last Add.
        tail: page.parts(),
        // Each passage and Scene before the block that follows it (ADRs 0546, 0552).
        before: insetsBefore,
        // A paragraph's grip dragged moves the paragraph, formatted (the prototype's).
        dropOn: dropParagraphOn,
        // Grouped under Move, Make, and Readers and versions, each entry with its keys (ADR 0536).
        // Add, between parts and at the end, offers text, a picture, and what the page can place
        // here: a chapter, or a Scene (the prototype's "+ Add").
        openMenu: (anchor, items) =>
          anchor.hasAttribute('data-gap')
            ? openMenu(
                anchor,
                [
                  ...items.map((item) => ({
                    label: item.label === 'Add text' ? 'Text' : 'Picture…',
                    icon: item.label === 'Add text' ? 'edit' : 'picture',
                    run: item.run,
                  })),
                  ...(page.adds().length
                    ? [{ separator: true as const }, ...page.adds(gapAt(anchor))]
                    : []),
                ],
                { label: 'Add', sprite: `${BRANDING_CSS_URL}/icons.svg` },
              )
            : openMenu(
                anchor,
                groupedMenu(
                  [...paragraphMoves(anchor, items), ...styleItems(anchor)].filter(
                    (i) => !i.disabled,
                  ),
                ),
                { label: 'Block options', sprite: `${BRANDING_CSS_URL}/icons.svg` },
              ),
        extraItems: (payload, caret) => [
          // A Scene from elsewhere, placed after the paragraph the cursor is in (ADR 0552).
          ...(payload.kind === 'description' && page.adds().length
            ? [
                {
                  label: 'Use a Scene after this paragraph…',
                  group: 'Make' as const,
                  run: () => {
                    for (const item of page.adds({ after: payload.id, caret: caret ?? 0 }))
                      if ('label' in item && item.label === 'A Scene from elsewhere…') item.run?.();
                  },
                },
              ]
            : []),
          ...(payload.kind === 'description'
            ? [
                {
                  label: 'Split at the cursor',
                  group: 'Make' as const,
                  run: () =>
                    job(async () => {
                      await settle();
                      const made = await splitAtCaret(tenant, entry, payload.id, caret ?? 0);
                      // The caret goes to the start of the second text (ADR 0539).
                      await page.refresh({ kind: 'text', payload: made.second, start: 0, end: 0 });
                      page.done(
                        'Text split',
                        // Undo checks that the two texts are as the split left them.
                        () => undoSplit(tenant, entry, made.operation, null),
                        { kind: 'text', payload: payload.id, start: caret ?? 0, end: caret ?? 0 },
                      );
                    }),
                },
              ]
            : []),
          {
            label: 'Move to another Chapter…',
            group: 'Move' as const,
            run: () =>
              job(async () => {
                const target = await askDestination(tenant, entry);
                if (!target) return;
                await settle();
                const [from, to] = await Promise.all([
                  outlineOf(tenant, entry),
                  outlineOf(tenant, target.id),
                ]);
                const at = placeOf(payload.id);
                const elements = from.elements;
                // A text's element is the text itself, by its id.
                const index = elements.findIndex((e) => e.id === payload.id);
                const next = index >= 0 ? (elements[index + 1]?.id ?? null) : null;
                const moved = await moveBlock(
                  tenant,
                  entry,
                  payload.id,
                  from.version,
                  target.id,
                  to.version,
                );
                await page.refresh(at);
                // Undo moves it back before the block that followed it, while it is still there.
                page.done(
                  `Moved to “${target.name}”`,
                  async () => {
                    const [there, home] = await Promise.all([
                      outlineOf(tenant, target.id),
                      outlineOf(tenant, entry),
                    ]);
                    if (!there.elements.some((e) => e.id === moved.payload_id)) throw new Refused();
                    await moveBlock(
                      tenant,
                      target.id,
                      moved.payload_id,
                      there.version,
                      entry,
                      home.version,
                      home.elements.some((e) => e.id === next) ? next : null,
                    );
                  },
                  at,
                );
              }),
          },
          {
            label: 'Make a Chapter of it',
            group: 'Make' as const,
            run: () => makeFrom([payload.id], 'Chapter'),
          },
          {
            label: 'Make a Scene, to use elsewhere',
            group: 'Make' as const,
            run: () => makeFrom([payload.id], 'Scene'),
          },
          {
            label: 'Who can see this…',
            group: 'Readers and versions' as const,
            run: () =>
              makeWho(async () => ({ blocks: [payload.id], splits: [] }), placeOf(payload.id)),
          },
          {
            label: 'Comment',
            group: 'Readers and versions' as const,
            run: () => {
              const block = area.querySelector<HTMLElement>(
                `[data-payload="${CSS.escape(payload.id)}"]`,
              );
              if (block) commentOn(block, targetOf(block, part, null));
            },
          },
          {
            label: 'Copy link',
            group: 'Readers and versions' as const,
            run: () =>
              job(async () => {
                await navigator.clipboard.writeText(
                  `${location.origin}${writingAddress(tenant, entry, 'read')}#element-${payload.id}`,
                );
                warning.textContent = 'Link copied.';
              }),
          },
        ],
        onSelect: (ids) => {
          selection.hidden = ids.length === 0;
          selectionCount.textContent = `${ids.length} ${ids.length === 1 ? 'block' : 'blocks'} selected`;
          selected = ids;
        },
      },

      createTextEditor: textEditor,
    });

    area.replaceChildren(editor.element);
    drawComments();
    sessionGoal.rebase();
    refreshCount(true);
    observed = fingerprint(editor.read());
    resync();
  }

  function changed() {
    if (!alive) return;

    const read = editor.read();
    const next = fingerprint(read);
    if (next === observed) return;
    observed = next;
    noteBlocks(read);
    sessionGoal.changed();
    refreshCount();
    dirty = true;

    void persist();
    status.textContent = blocked
      ? 'Review the saved version before continuing.'
      : 'Unsaved changes';

    clearTimeout(timer);
    timer = setTimeout(() => void save(), 900);
  }

  const otherDrafts = await readDrafts(key).catch(() => []);
  mount(initial);
  void loadComments();
  if (otherDrafts.length > 1) {
    const alternatives = element('details');
    alternatives.append(element('summary', 'Other unsent drafts'));
    for (const saved of otherDrafts)
      alternatives.append(
        button(new Date(saved.savedAt).toLocaleString(), () => {
          if (saving) return;
          selectDraft(key, saved);
          mount(saved.draft.payloads);
          original = saved.draft.original;
          receipt = saved.draft.receipt;
          dirty = true;
          void persist();
          conflict();
        }),
      );
    details.append(alternatives);
  }

  for (const event of ['input', 'change', 'click'])
    area.addEventListener(event, () => queueMicrotask(changed));
  // Typing in a passage or a Scene changes the part's words, not its own blocks.
  area.addEventListener('input', (event) => {
    if (!(event.target instanceof Element) || !event.target.closest('.work-passage, .work-scene'))
      return;
    refreshCount();
    sessionGoal.changed();
  });

  // A run of typing in one text is one step; a pause, a new paragraph, formatting or a move
  // elsewhere ends it (ADR 0540).
  area.addEventListener('input', (event) => {
    const text = event.target;
    if (!(text instanceof HTMLTextAreaElement) || !text.classList.contains('editor-content'))
      return;
    const row = text.closest<HTMLElement>(
      '[data-payload], [data-passage-payload], [data-scene-payload]',
    );
    const payload =
      row?.dataset.payload ?? row?.dataset.passagePayload ?? row?.dataset.scenePayload;
    if (!payload) return;
    const before = known.get(payload) ?? '';
    known.set(payload, text.value);
    steps.typed({ part, payload, before, after: text.value, text: () => textOf(payload) });
  });
  area.addEventListener(
    'keydown',
    (event) => {
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        // Formatting, cutting and pasting are steps of their own.
        if (event.altKey || ['b', 'i', 'k', 'u', 'v', 'x'].includes(key)) steps.alone();
      } else if (/^(arrow|home|end|page)/.test(key)) steps.seal();
    },
    true,
  );
  area.addEventListener('pointerdown', () => steps.seal(), true);
  bar.element.addEventListener('click', () => steps.alone(), true);
  const self = {
    read: () => editor.read(),
    put: (payloads: DraftPayload[]) => {
      // Mounting takes the blocks as seen; they are a change from what was on the page, to save.
      const was = observed;
      mount(payloads);
      observed = was;
      changed();
    },
  };
  parts.set(part, self);

  function conflict() {
    blocked = true;
    status.textContent = 'This manuscript changed elsewhere. Your draft is kept in this browser.';

    conflicts.replaceChildren(
      element('p', 'Compare the saved manuscript before choosing how to continue.'),
    );

    const currentText = element('pre');
    conflicts.append(currentText);

    void read()
      .then((current) => {
        if (alive)
          currentText.textContent = current.payloads
            .filter((p) => p.kind === 'description')
            .map((p) => p.content)
            .join('\n\n');
      })
      .catch((error) => {
        if (alive) warning.textContent = message(error);
      });

    for (const [label, keep] of [
      ['Continue with my draft', true],
      ['Use saved manuscript', false],
    ] as const) {
      conflicts.append(
        button(label, () => {
          void (async () => {
            try {
              const current = await read();
              if (!alive) return;

              original = current;
              receipt = { id: current.id, information: current };

              if (!keep) {
                mount(current.payloads);
                dirty = false;
                await serial;
                await removeDraft(key);
              } else {
                dirty = true;
                await persist();
              }

              blocked = false;
              conflicts.replaceChildren();
              status.textContent = keep ? 'Your draft is ready to save.' : 'Saved';

              if (keep) await save();
            } catch (error) {
              warning.textContent = message(error);
            }
          })();
        }),
      );
    }
  }

  async function applyRepositoryUpdate(
    action: () => Promise<void>,
    options?: { composition: boolean },
  ) {
    if (!alive || dirty || saving || blocked) {
      throw new Error('Save your draft and resolve any conflicts before accepting an update.');
    }
    saving = true;
    area.inert = true;
    try {
      await action();
      if (!alive) return;
      if (options?.composition) {
        blocked = true;
        await page.refresh();
        return;
      }
      // The server may have accepted an update even if the following read fails.
      // Keep the mounted draft protected until its current versions can be read.
      blocked = true;
      const current = await read();
      if (!alive) return;
      original = current;
      receipt = { id: current.id, information: current };
      mount(current.payloads);
      observed = fingerprint(current.payloads);
      await serial;
      try {
        await removeDraft(key);
      } catch {
        warning.textContent = 'Saved on the server. Browser recovery could not be cleared.';
      }
      dirty = false;
      blocked = false;
      status.textContent = 'Saved';
    } catch (error) {
      if (blocked)
        status.textContent = 'Update accepted. Reload to read the saved manuscript before editing.';
      throw error;
    } finally {
      saving = false;
      area.inert = blocked;
    }
  }

  async function save() {
    if (!alive || saving || blocked || !dirty) return;

    saving = true;
    const sent = fingerprint(editor.read());

    const draft = {
      title: original.title,
      type: 'manuscript',
      isPublic: original.is_public,
      payloads: editor.read(),
      receipt,
    };

    try {
      await editor.ready();
      await persist();
      status.textContent = 'Saving…';

      const saved = await saveInformationBundle({ client, tenantId: tenant, original, draft });

      if (!alive) return;

      original = saved;
      receipt = { id: saved.id, information: saved };

      await serial;
      if (fingerprint(editor.read()) === sent) {
        dirty = false;
        serial = serial
          .then(() => removeDraft(key))
          .catch(() => {
            warning.textContent = 'Saved on the server. Browser recovery could not be cleared.';
          });
        await serial;
        status.textContent = 'Saved';
      } else {
        await persist();
        status.textContent = 'Saving your latest changes…';
      }
    } catch (error) {
      if (!alive) return;

      if (error instanceof LorenzoApiError && [401, 403, 404].includes(error.status)) {
        alive = false;
        editor.destroy();
        await serial;
        await forgetDrafts(key);
        host.textContent = 'This manuscript is no longer available.';
      } else if (error instanceof LorenzoApiError && error.status === 412) conflict();
      else status.textContent = `${message(error)} Your draft is kept here. Use Save now to retry.`;
    } finally {
      saving = false;
    }

    if (alive && dirty && !blocked && status.textContent === 'Saving your latest changes…')
      timer = setTimeout(() => void save(), 100);
  }

  if (blocked) conflict();
  else if (recovered) timer = setTimeout(() => void save(), 900);

  let leaving = false;
  window.addEventListener(
    'beforeunload',
    (event) => {
      if (dirty && !persisted && !leaving) {
        event.preventDefault();
      }
    },
    { signal: off.signal },
  );

  // Leaving by a link with changes that were not kept anywhere asks first, in words (ADR 0494, W2).
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element | null)?.closest?.(
        'a[href]',
      ) as HTMLAnchorElement | null;
      if (!link || !dirty || persisted || leaving) return;
      if (link.target === '_blank' || link.origin !== location.origin) return;
      if (link.pathname === location.pathname && link.search === location.search) return;
      event.preventDefault();
      event.stopPropagation();
      void confirmDialog({
        title: 'Leave without saving?',
        body: 'Your latest changes are not saved yet, and could not be kept in this browser.',
        confirm: 'Leave anyway',
        cancel: 'Stay',
        danger: true,
      }).then((go) => {
        if (!go) return;
        leaving = true;
        location.assign(link.href);
      });
    },
    { capture: true, signal: off.signal },
  );

  const stop = () => {
    if (!alive) return;
    alive = false;
    clearTimeout(timer);
    clearTimeout(lengthTimer);
    editor.destroy();
    for (const view of [...passageViews.values(), ...sceneViews.values()]) view.destroy();
  };

  window.addEventListener('pagehide', stop, { once: true, signal: off.signal });
  window.addEventListener('lorenzo:sign-out', stop, { once: true, signal: off.signal });

  /** The telling gets a text of its own, a copy of the Scene's as it is now, and shows it. */
  const makeIndependent = async (of: Telling) => {
    try {
      await settle();
      // As it is now: its Details may have changed it since the page read it.
      const now = await unwrap(
        await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant, id: of.id } },
        }),
      );
      await unwrap(
        await client.POST('/tenants/{tenant_id}/writing/tellings/{id}/independent', {
          params: { path: { tenant_id: tenant, id: of.id }, header: { 'if-match': now.version } },
        }),
      );
      await page.refresh();
      shell?.toast({ kind: 'ok', title: 'This telling has a text of its own now' });
    } catch (error) {
      shell?.toast({ kind: 'error', title: message(error) });
    }
  };

  /** Show the source, or formatted while typing again; remembered for the account (ADR 0538). */
  const toggleSource = () => {
    layout = layout === 'source' ? 'live' : 'source';
    rememberLayout(layout);
    mount(editor.read());
  };

  return {
    // Before the page opens another part or changes the outline, what was typed is saved.
    leave: async () => {
      if (!alive) return;
      clearTimeout(timer);
      await settle();
    },
    busy: () => {
      const at = document.activeElement;
      return (
        dirty ||
        saving ||
        (at instanceof HTMLElement &&
          host.contains(at) &&
          (at.isContentEditable || at.matches('textarea, input')))
      );
    },
    destroy: () => {
      stop();
      off.abort();
      watcher.disconnect();
      markWatcher.disconnect();
      bar.destroy();
      if (parts.get(part) === self) parts.delete(part);
    },
    menu: () => ({
      view: [
        {
          label: 'Show the source',
          icon: 'code',
          keys: `${/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'} /`,
          checked: layout === 'source',
          toggle: true,
          run: toggleSource,
        },
        ...(layout === 'live'
          ? [
              {
                label: 'Show markup in the paragraph you write in',
                checked: markup === 'paragraph',
                toggle: true,
                run: () => {
                  markup = markup === 'paragraph' ? 'caret' : 'paragraph';
                  rememberMarkup(markup);
                  mount(editor.read());
                },
              },
            ]
          : []),
        {
          label: 'Show the formatting bar on a selection',
          checked: barOn,
          toggle: true,
          run: () => {
            barOn = !barOn;
            rememberBar(barOn);
          },
        },
      ],
      work: [
        ...(telling
          ? [
              {
                label: 'Make an independent copy',
                icon: 'fork',
                run: () => void makeIndependent(telling),
              },
            ]
          : []),
        {
          label: 'Comment on this part',
          icon: 'quote',
          run: () => commentOn(heading, { entry: part, payload: null, quote: null }),
        },
        { label: 'Comments…', icon: 'quote', run: () => void showComments() },
        {
          label: 'Export…',
          icon: 'export',
          run: () =>
            showDetails(true, exports.querySelector<HTMLElement>('summary, button, select')),
        },
      ],
      other: [
        {
          label: 'Rename…',
          icon: 'edit',
          run: () =>
            void askTitle('Rename this writing', 'Rename', heading.textContent ?? '').then(
              (name) => {
                if (name) return saveTitle(name);
              },
            ),
        },
        { label: 'Save now', icon: 'save', run: () => void save() },
        ...(telling
          ? [
              {
                label: 'Open the Scene on its own',
                icon: 'kind-scene',
                run: () => location.assign(address(tenant, telling.scene)),
              },
            ]
          : []),
      ],
    }),
    details: () => showDetails(drawer.dataset.open !== 'true'),
    // Comment and Comments, in the palette with the key (ADR 0567).
    commands: () => [
      {
        id: 'writing.comment',
        name: 'Comment',
        keys: 'Ctrl Alt M',
        keywords: ['comment', 'note', 'review', 'remark'],
        run: commentHere,
      },
      {
        id: 'writing.comments',
        name: 'Comments',
        keywords: ['comments', 'notes', 'threads', 'review'],
        run: () => void showComments(),
      },
    ],
    focusMode,
    source: toggleSource,
    history: async (place, leave) => {
      const tell = (kind: 'ok' | 'error', title: string) => {
        shell?.toast({ kind, title });
      };
      const part = partName();
      const views = [...passageViews.values()];
      // A passage keeps versions of its own: History shows the part's text or one passage's,
      // chosen first among its picks (ADR 0546).
      const which = views.length ? element('select', '', 'text-input') : undefined;
      if (which) {
        which.dataset.fk = 'history-text';
        which.append(new Option('The part’s own text', ''));
        for (const [n, view] of views.entries())
          which.append(
            new Option(
              `Passage ${n + 1}, ${view.readers()?.words ?? 'readers of its own'}`,
              view.id,
            ),
          );
      }
      const show = () => {
        const view = which ? passageViews.get(which.value) : undefined;
        // The picker is drawn again with each History, and keeps its focus.
        const refocus = document.activeElement === which;
        const shown = view
          ? historyPlace(place, {
              tenant,
              information: view.id,
              title: `${part}, passage ${views.indexOf(view) + 1}`,
              current: () => structuredClone(view.payloads()),
              restore: restoreTexts,
              tell,
              texts: which,
            })
          : historyPlace(place, {
              tenant,
              information: informationId,
              title: part,
              current: () => editor.read(),
              restore: restoreTexts,
              load: (payloads, title) => {
                loadVersion(payloads, title);
                leave();
              },
              tell,
              texts: which,
            });
        if (refocus) which?.focus();
        return shown;
      };
      which?.addEventListener('change', () => void show());
      return show();
    },
    texts: () => [
      ...editor
        .read()
        .flatMap((p) => (p.kind === 'description' ? [{ payload: p.id, content: p.content }] : [])),
      // A passage's texts, and a Scene's, as written on the page now (ADRs 0546, 0552).
      ...[...passageViews.values(), ...sceneViews.values()].flatMap((view) => view.texts()),
    ],
    select: (payload, start, end) => {
      const id = CSS.escape(payload);
      const text = host.querySelector<HTMLTextAreaElement>(
        `[data-payload="${id}"] textarea.editor-content, [data-passage-payload="${id}"] textarea.editor-content, [data-scene-payload="${id}"] textarea.editor-content`,
      );
      const control = text && controls.get(text);
      if (control) control.select(start, end);
    },
  };
}
