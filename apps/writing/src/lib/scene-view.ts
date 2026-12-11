// A Scene drawn where its part's outline places it (ADR 0552): all of its text, edited with the
// page's text editor and saved to the text it reads (its Scene's when shared, its own otherwise),
// a quiet note in the margin that says which, and a grip that moves it among the blocks.

import {
  type BundleReceipt,
  type Information,
  renderInformationPayloads,
  saveInformationBundle,
} from '@lorenzo/information-editor';
import { parse, render } from '@lorenzo/lorenzoscript';
import { client, loadFile, unwrap } from './api';
import { entityOf, outlineOf } from './composition';
import { insetPlaces } from './insets';

type TextEditor = { value(): string; focus(): void; destroy(): void };

/** The drag type of a Scene's grip: the Scene's telling. */
export const SCENE_DRAG = 'application/x-lorenzo-scene';

export type SceneView = {
  id: string;
  element: HTMLElement;
  /** Its name and whether it shares its Scene's text, once read. */
  name(): string;
  shared(): boolean;
  /** Show its title in the text, or not, as its telling now says. */
  showTitle(show: boolean): void;
  /** Its texts, as written on the page now. */
  texts(): { payload: string; content: string }[];
  /** Save what was written in it, and wait for that save. */
  flush(): Promise<void>;
  /** Draw its texts again with the page's text editor, keeping what was written. */
  remount(): void;
  destroy(): void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

/** The views on the page that edit the same text: one Scene shared twice keeps both in step. */
const editing = new Map<string, Set<(saved: Information, from: SceneView) => void>>();

export function sceneView(options: {
  tenant: string;
  id: string;
  sprite: string;
  textEditor(container: HTMLElement, label: string, content: string): TextEditor;
  /** The grip was chosen, or its menu asked for: the Scene's menu. */
  onMenu(anchor: HTMLElement, view: SceneView): void;
  /** Its note in the margin was chosen: the Scene's card, taking focus when chosen by a key. */
  onCard(anchor: HTMLElement, view: SceneView, takeFocus: boolean): void;
  /** Alt and an arrow on the grip: move it one place up (-1) or down (1). */
  onMove(view: SceneView, step: -1 | 1): void;
  /** Its texts are on the page: the part's words count them. */
  onRead(): void;
  /** A save failed, or it could not be read, in words. */
  onError(message: string): void;
}): SceneView {
  const { tenant, id } = options;
  // A group, not a region: the same Scene may stand on the page more than once.
  const element = el('div', '', 'work-scene');
  element.setAttribute('role', 'group');
  element.dataset.telling = id;
  element.setAttribute('aria-label', 'Scene');

  const icon = (name: string) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icon');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `${options.sprite}#icon-${name}`);
    svg.append(use);
    return svg;
  };

  const grip = el('button', '', 'icon-button work-scene-grip');
  grip.type = 'button';
  grip.dataset.fk = `scene-${id}`;
  grip.setAttribute('aria-haspopup', 'menu');
  grip.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown Shift+F10');
  grip.title = 'Move or more';
  grip.append(icon('drag'));
  grip.draggable = true;
  const mark = el('button', '', 'scene-mark');
  mark.type = 'button';
  mark.setAttribute('aria-haspopup', 'dialog');
  const markWords = el('span', 'Scene', 'what');
  mark.append(icon('kind-telling'), markWords);
  const title = el('h2', '', 'work-scene-title');
  title.hidden = true;
  const empty = el('p', 'A text of its own, empty so far: write it here.', 'caption');
  empty.hidden = true;
  const body = el('div', '', 'stack-tight');
  const head = el('div', '', 'work-scene-head');
  head.append(grip, mark);
  element.append(head, title, empty, body);

  let name = 'Scene';
  let shared = true;
  let info: Information | null = null;
  let receipt: BundleReceipt = { id: crypto.randomUUID() };
  const texts = new Map<string, TextEditor>();
  const rows = new Map<string, { row: HTMLElement; label: string }>();
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> = Promise.resolve();
  let peers: Set<(saved: Information, from: SceneView) => void> | null = null;

  const say = () => {
    markWords.textContent = shared ? 'Scene, shared' : 'Scene, own text';
    mark.title = shared
      ? 'A Scene: edits here change every place that uses it'
      : 'A Scene with its own text: edits here change only this place';
    element.toggleAttribute('data-shared', shared);
    element.setAttribute('aria-label', `Scene “${name}”${shared ? ', shared' : ''}`);
    mark.setAttribute(
      'aria-label',
      // Its words first, as it shows them, then whose details it opens.
      `${markWords.textContent}: details of “${name}”`,
    );
    grip.setAttribute('aria-label', `Scene “${name}”: move or more`);
  };

  const written = () =>
    info?.payloads.map((p) => {
      const text = texts.get(p.id);
      return text && p.kind === 'description' ? { ...p, content: text.value() } : p;
    }) ?? [];
  const textOfPayload = (p: { kind: string; content?: string }) =>
    p.kind === 'description' ? p.content : undefined;
  const changedSince = () =>
    !!info &&
    written().some((p, i) => {
      const was = info?.payloads[i];
      return was && textOfPayload(was) !== textOfPayload(p);
    });

  const save = () => {
    saving = saving.then(async () => {
      if (!alive || !info || !changedSince()) return;
      try {
        const saved = await saveInformationBundle({
          client,
          tenantId: tenant,
          original: info,
          draft: {
            title: info.title,
            type: 'manuscript',
            isPublic: info.is_public,
            payloads: written(),
            receipt,
          },
        });
        info = saved;
        receipt = { id: saved.id, information: saved };
        for (const peer of peers ?? []) peer(saved, view);
      } catch (error) {
        options.onError(error instanceof Error ? error.message : 'This Scene could not be saved.');
        throw error;
      }
    });
    return saving;
  };

  body.addEventListener('input', () => {
    empty.hidden = true;
    clearTimeout(timer);
    timer = setTimeout(() => void save().catch(() => {}), 900);
  });

  /** Another view of the same text saved: take its version, and its words where none are typed. */
  const adopt = (saved: Information, from: SceneView) => {
    if (from === view || !alive) return;
    info = saved;
    receipt = { id: saved.id, information: saved };
    for (const payload of saved.payloads) {
      const at = rows.get(payload.id);
      const text = texts.get(payload.id);
      if (!at || !text || payload.kind !== 'description') continue;
      if (at.row.contains(document.activeElement) || text.value() === payload.content) continue;
      text.destroy();
      at.row.replaceChildren();
      texts.set(payload.id, options.textEditor(at.row, at.label, payload.content));
    }
  };

  const view: SceneView = {
    id,
    element,
    name: () => name,
    shared: () => shared,
    showTitle: (show) => {
      title.hidden = !show;
    },
    texts: () => [...texts].map(([payload, text]) => ({ payload, content: text.value() })),
    flush: async () => {
      clearTimeout(timer);
      await save();
    },
    remount: () => {
      for (const [payload, text] of texts) {
        const at = rows.get(payload);
        if (!at) continue;
        const value = text.value();
        text.destroy();
        at.row.replaceChildren();
        texts.set(payload, options.textEditor(at.row, at.label, value));
      }
    },
    destroy: () => {
      alive = false;
      clearTimeout(timer);
      peers?.delete(adopt);
      for (const text of texts.values()) text.destroy();
    },
  };

  grip.addEventListener('click', () => options.onMenu(grip, view));
  mark.addEventListener('click', (event) => options.onCard(mark, view, event.detail === 0));
  grip.addEventListener('keydown', (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      options.onMenu(grip, view);
      return;
    }
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    options.onMove(view, event.key === 'ArrowUp' ? -1 : 1);
  });
  grip.addEventListener('dragstart', (event) => {
    event.dataTransfer?.setData(SCENE_DRAG, id);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
    // Marked after the drag has begun: Chromium ends a drag whose source changes as it starts.
    setTimeout(() => {
      element.dataset.dragging = '';
    });
  });
  grip.addEventListener('dragend', () => {
    delete element.dataset.dragging;
  });

  void (async () => {
    const outline = await outlineOf(tenant, id);
    name = outline.name;
    shared = outline.uses_scene_manuscript;
    say();
    title.textContent = outline.name;
    title.hidden = outline.shows_title === false;
    const source = outline.manuscript_source_id;
    if (!source) throw new Error('This Scene could not be read.');
    const entity = await entityOf(tenant, source);
    let found = entity.information.find((i) => i.type === 'manuscript');
    // A Scene told with a text of its own starts empty (ADR 0342): its first text is made here.
    if (!found)
      found = await unwrap(
        await client.POST('/tenants/{tenant_id}/entities/{entity_id}/information', {
          params: { path: { tenant_id: tenant, entity_id: source } },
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
    const editor = await unwrap(
      await client.GET('/tenants/{tenant_id}/information/{information_id}/editor', {
        params: { path: { tenant_id: tenant, information_id: found.id } },
      }),
    );
    if (!alive) return;
    info = editor;
    receipt = { id: editor.id, information: editor };
    peers = editing.get(editor.id) ?? new Set();
    editing.set(editor.id, peers);
    peers.add(adopt);
    // Its passages, to their readers, in their places: edited on the Scene's own page.
    const places = insetPlaces(outline.elements);
    const passagesBefore = (block: string | null) =>
      (places.get(block) ?? []).filter((inset) => inset.kind === 'passage');
    const drawPassage = async (passage: string) => {
      const box = el('div', '', 'work-scene-passage');
      box.append(
        el('p', 'A passage with readers of its own: edit it on the Scene’s page.', 'caption'),
      );
      body.append(box);
      const read = await unwrap(
        await client.GET('/tenants/{tenant_id}/information/{information_id}/editor', {
          params: { path: { tenant_id: tenant, information_id: passage } },
        }),
      ).catch(() => null);
      for (const payload of read?.payloads ?? []) {
        const text = el('div', '', 'ls-content');
        if (payload.kind === 'description') text.innerHTML = render(parse(payload.content));
        box.append(text);
      }
    };
    let number = 0;
    for (const payload of editor.payloads) {
      for (const passage of passagesBefore(payload.id)) void drawPassage(passage.id);
      const row = el('div', '', 'stack-tight');
      row.dataset.scenePayload = payload.id;
      body.append(row);
      if (payload.kind === 'description') {
        number += 1;
        const label = number === 1 ? `Scene “${name}”` : `Scene “${name}”, text ${number}`;
        rows.set(payload.id, { row, label });
        texts.set(payload.id, options.textEditor(row, label, payload.content));
      } else
        renderInformationPayloads(row, {
          information: { ...editor, payloads: [payload] },
          renderText: () => {},
          loadFile,
        });
    }
    for (const passage of passagesBefore(null)) void drawPassage(passage.id);
    empty.hidden = editor.payloads.some((p) => p.kind !== 'description' || p.content.trim());
    options.onRead();
  })().catch((error: unknown) => {
    if (!alive) return;
    body.replaceChildren(el('p', 'This Scene could not be read.', 'caption'));
    options.onError(error instanceof Error ? error.message : 'This Scene could not be read.');
  });

  return view;
}
