// A restricted passage drawn where it stands in the part (ADR 0546 R4): its texts are edited like
// the part's own, through the page's text editor, and saved to the passage itself; its badge says
// in words who reads it and opens "Who can see this…".
import {
  type BundleReceipt,
  type Information,
  renderInformationPayloads,
  saveInformationBundle,
} from '@lorenzo/information-editor';
import { client, loadFile, unwrap } from './api';
import { type PassageReaders, readPassage } from './passages';

type TextEditor = { value(): string; focus(): void; destroy(): void };

export type PassageView = {
  id: string;
  element: HTMLElement;
  /** Who reads it, once read. */
  readers(): PassageReaders | null;
  /** Its blocks, its texts as written on the page now, for History. */
  payloads(): Information['payloads'];
  /** Its texts, as written on the page now. */
  texts(): { payload: string; content: string }[];
  /** Save what was written in it, and wait for that save. */
  flush(): Promise<void>;
  /** Read who reads it again, for the badge. */
  reread(): Promise<void>;
  /** Draw its texts again with the page's text editor, keeping what was written: the page's
   * layout changed (formatted, or its source). */
  remount(): void;
  destroy(): void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

export function passageView(options: {
  tenant: string;
  id: string;
  sprite: string;
  textEditor(container: HTMLElement, label: string, content: string): TextEditor;
  /** The badge was chosen: change who reads the passage. */
  onWho(view: PassageView): void;
  /** A save failed, in words. */
  onError(message: string): void;
}): PassageView {
  const { tenant, id } = options;
  const element = el('section', '', 'work-passage');
  element.dataset.passage = id;
  element.setAttribute('aria-label', 'Passage with readers of its own');

  const badge = el('button', '', 'passage-badge');
  badge.type = 'button';
  badge.title = 'Who can see this…';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `${options.sprite}#icon-private`);
  svg.append(use);
  const words = el('span', 'Reading who can see this…', 'who');
  badge.append(svg, words);
  const body = el('div', '', 'stack-tight');
  element.append(badge, body);

  let readers: PassageReaders | null = null;
  let info: Information | null = null;
  let receipt: BundleReceipt = { id };
  const texts = new Map<string, TextEditor>();
  const rows = new Map<string, { row: HTMLElement; label: string }>();
  let alive = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<void> = Promise.resolve();

  const say = (found: PassageReaders) => {
    readers = found;
    words.textContent = found.words;
    badge.setAttribute('aria-label', `Who can see this passage: ${found.words}. Change`);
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
            type: 'manuscript_passage',
            isPublic: info.is_public,
            payloads: written(),
            receipt,
          },
        });
        info = saved;
        receipt = { id: saved.id, information: saved };
      } catch (error) {
        options.onError(
          error instanceof Error ? error.message : 'This passage could not be saved.',
        );
        throw error;
      }
    });
    return saving;
  };

  body.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void save().catch(() => {}), 900);
  });

  const view: PassageView = {
    id,
    element,
    readers: () => readers,
    payloads: () => written(),
    texts: () => [...texts].map(([payload, text]) => ({ payload, content: text.value() })),
    flush: async () => {
      clearTimeout(timer);
      await save();
    },
    reread: async () => say(await readPassage(tenant, id)),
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
      for (const text of texts.values()) text.destroy();
    },
  };
  badge.addEventListener('click', () => options.onWho(view));

  void Promise.all([
    client
      .GET('/tenants/{tenant_id}/information/{information_id}/editor', {
        params: { path: { tenant_id: tenant, information_id: id } },
      })
      .then(unwrap),
    readPassage(tenant, id),
  ])
    .then(([found, who]) => {
      if (!alive) return;
      info = found;
      receipt = { id: found.id, information: found };
      say(who);
      let number = 0;
      for (const payload of found.payloads) {
        const row = el('div', '', 'stack-tight');
        row.dataset.passagePayload = payload.id;
        body.append(row);
        if (payload.kind === 'description') {
          number += 1;
          const label = number === 1 ? 'Passage' : `Passage, text ${number}`;
          rows.set(payload.id, { row, label });
          texts.set(payload.id, options.textEditor(row, label, payload.content));
        } else
          renderInformationPayloads(row, {
            information: { ...found, payloads: [payload] },
            renderText: () => {},
            loadFile,
          });
      }
    })
    .catch(() => {
      if (alive) words.textContent = 'This passage could not be read.';
    });

  return view;
}
