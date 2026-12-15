// Comments on a passage (ADR 0567, C2): a thread sits on a part, on one of its blocks and on the
// words that were selected. In Write a quiet mark in the margin beside the block says how many
// messages its threads hold and opens the thread's card beside it; on a phone the card is a sheet
// from the bottom. "Comment" in the formatting bar, the block menu and the palette starts a thread
// on what is selected; "Comments" in ⋯ lists every thread of the part. Read shows none of them.
import { closeDialog, fadeOnDismiss, openDialog, openMenu } from '@lorenzo/app-shell';
import { parse, render } from '@lorenzo/lorenzoscript';
import { createEditor } from '@lorenzo/lorenzoscript-editor';
import { client, unwrap } from './api';
import { BRANDING_CSS_URL } from './config';

const SPRITE = `${BRANDING_CSS_URL}/icons.svg`;

import { closeButton, el, showCard, svg } from './entry-dialog';

export type Thread = Awaited<ReturnType<typeof readThreads>>[number];
type Message = Thread['replies'][number];

/** Every thread on the part and the parts below it, oldest first. */
export async function readThreads(tenant: string, part: string) {
  const read = unwrap(
    await client.GET('/tenants/{tenant_id}/writing/entries/{id}/comments', {
      params: { path: { tenant_id: tenant, id: part } },
    }),
  );
  return (await read).threads;
}

/** What a new thread is on: the part the block is listed in, the block, and the words. */
export type CommentTarget = { entry: string; payload: string | null; quote: string | null };

/**
 * Where a comment from `container` goes: the block it is in, in the part it is listed in (a
 * Scene told in place is its telling), or the part `mounted` itself when it is in no block.
 */
export function targetOf(
  container: Element | null,
  mounted: string,
  quote: string | null,
): CommentTarget {
  const block = container?.closest<HTMLElement>(
    '[data-payload], [data-passage-payload], [data-scene-payload]',
  );
  const payload =
    block?.dataset.payload ?? block?.dataset.passagePayload ?? block?.dataset.scenePayload ?? null;
  const telling = container?.closest<HTMLElement>('[data-telling]')?.dataset.telling;
  const words = quote?.replace(/\s+/g, ' ').trim().slice(0, 500) || null;
  return { entry: telling ?? mounted, payload, quote: payload ? words : null };
}

/** The words of a message: its text, drawn as LorenzoScript, no outside pictures. */
const drawn = (content: string) => {
  const box = el('div', '', 'ls-content comment-text');
  box.innerHTML = render(parse(content), { externalImages: false });
  return box;
};

const when = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );

/** How many threads there are, in words, for a mark's label. */
export const countWords = (threads: Thread[]) =>
  `${threads.length} ${threads.length === 1 ? 'comment' : 'comments'}`;

type CardOptions = {
  tenant: string;
  /** Something changed: the threads are read again, and the marks drawn again. */
  changed(): Promise<Thread[]>;
  /** Where a thread's card goes, once the marks are drawn again: its mark, or the part's title. */
  anchorOf(thread: Thread): HTMLElement;
  /** Something failed, in words. */
  failed(message: string): void;
};

/** A box to write a message in: the LorenzoScript field of the rest of Writing, so a comment can
 * be formatted and link to an entry. `area` is its text; `box` goes in the card. */
function writeBox(label: string, value = '') {
  const box = el('div', '', 'comment-input');
  const area = el('textarea');
  area.setAttribute('aria-label', label);
  area.value = value;
  area.rows = 3;
  area.maxLength = 10000;
  box.append(area);
  createEditor({
    textarea: area,
    layout: 'tabs',
    toolbar: ['bold', 'italic', 'bullets'],
    render: (source) => render(parse(source), { externalImages: false }),
  });
  return { box, area };
}

async function put(
  tenant: string,
  id: string,
  body: {
    entry_id: string;
    content: string;
    parent_id?: string | null;
    payload_id?: string | null;
    quote?: string | null;
  },
  version?: number,
) {
  return unwrap(
    await client.PUT('/tenants/{tenant_id}/writing/comments/{id}', {
      params: {
        path: { tenant_id: tenant, id },
        header: version === undefined ? {} : { 'if-match': String(version) },
      },
      body,
    }),
  );
}

/** The thread's card beside `anchor`, or a sheet on a phone: its messages, a reply, and what is
 * done to it. It takes focus, in the reply, since it is written in. */
export function openThread(anchor: HTMLElement, thread: Thread, options: CardOptions) {
  const { tenant } = options;
  const box = el('div', '', 'entry-dialog comment-card');
  box.setAttribute('role', 'dialog');
  box.dataset.sheet = '';
  const heading = el('h2', thread.resolved ? 'Comment, resolved' : 'Comment', 'entry-dialog-name');
  heading.id = `comment-${thread.id}`;
  box.setAttribute('aria-labelledby', heading.id);
  box.append(heading);
  if (thread.quote) box.append(el('blockquote', thread.quote, 'comment-quote'));
  else if (!thread.payload_id) box.append(el('p', 'On the whole part', 'caption'));

  let finish: (restore: boolean) => void = () => {};
  // After a reply or an edit the card stays open, with the thread as saved; after Resolve, Reopen
  // or Delete thread it closes.
  const job =
    (run: () => Promise<unknown>, stay = true) =>
    async () => {
      try {
        await run();
        const fresh = await options.changed();
        finish(false);
        const again = stay && fresh.find((t) => t.id === thread.id);
        if (again) openThread(options.anchorOf(again), again, options);
      } catch (error) {
        options.failed(error instanceof Error ? error.message : 'The comment could not be saved.');
      }
    };
  const button = (label: string, run: () => void, className = 'btn btn-text') => {
    const b = el('button', label, className);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  };

  const list = el('ol', '', 'comment-messages');
  const message = (m: Message, first: boolean) => {
    const item = el('li', '', 'comment-message');
    const who = el('p', '', 'comment-who');
    who.append(el('strong', m.author_name), ` · ${when(m.created_at)}`);
    item.append(who, drawn(m.content));
    if (m.mine) {
      // Edit and Delete for one's own message, in its "⋯".
      const edit = () => {
        const { box: field, area } = writeBox('Your comment', m.content);
        const save = button(
          'Save',
          () =>
            void job(() =>
              put(
                tenant,
                m.id,
                first
                  ? {
                      entry_id: thread.entry_id,
                      content: area.value,
                      payload_id: thread.payload_id,
                      quote: thread.quote,
                    }
                  : { entry_id: thread.entry_id, content: area.value, parent_id: thread.id },
                m.version,
              ),
            )(),
          'btn btn-secondary',
        );
        item.replaceChildren(who, field, save);
        area.focus();
      };
      const remove = () =>
        void job(async () =>
          unwrap(
            await client.DELETE('/tenants/{tenant_id}/writing/comments/{id}', {
              params: { path: { tenant_id: tenant, id: m.id } },
            }),
          ),
        )();
      const more = el('button', '', 'btn btn-text comment-more');
      more.type = 'button';
      more.append(svg('more'));
      more.setAttribute('aria-label', 'Your message: more');
      more.setAttribute('aria-haspopup', 'menu');
      more.addEventListener('click', () =>
        openMenu(
          more,
          [
            { label: 'Edit', icon: 'edit', run: edit },
            // The first message is the thread: "Delete thread" takes it with its replies.
            ...(first ? [] : [{ label: 'Delete', icon: 'delete', danger: true, run: remove }]),
          ],
          { label: 'Your message', sprite: SPRITE },
        ),
      );
      who.append(more);
    }
    return item;
  };
  list.append(message(thread, true), ...thread.replies.map((r) => message(r, false)));
  box.append(list);

  const { box: replyBox, area: reply } = writeBox(
    thread.resolved ? 'Reply, which opens it again' : 'Reply',
  );
  reply.dataset.first = '';
  box.append(replyBox);
  const actions = el('div', '', 'entry-dialog-actions');
  actions.append(
    button(
      'Reply',
      () =>
        void job(async () => {
          if (!reply.value.trim()) throw new Error('Write a reply first.');
          await put(tenant, crypto.randomUUID(), {
            entry_id: thread.entry_id,
            parent_id: thread.id,
            content: reply.value,
          });
        })(),
      'btn btn-primary',
    ),
    button(
      thread.resolved ? 'Reopen' : 'Resolve',
      () =>
        void job(async () => {
          const path = { path: { tenant_id: tenant, id: thread.id } };
          await unwrap(
            thread.resolved
              ? await client.DELETE('/tenants/{tenant_id}/writing/comments/{id}/resolved', {
                  params: path,
                })
              : await client.PUT('/tenants/{tenant_id}/writing/comments/{id}/resolved', {
                  params: path,
                }),
          );
        }, false)(),
      'btn btn-secondary',
    ),
  );
  let sure = false;
  const remove = button('Delete thread', () => {
    // A second press deletes: nothing asks in a dialog over the card.
    if (!sure) {
      sure = true;
      remove.textContent = 'Delete the whole thread?';
      return;
    }
    void job(
      async () =>
        unwrap(
          await client.DELETE('/tenants/{tenant_id}/writing/comments/{id}', {
            params: { path: { tenant_id: tenant, id: thread.id } },
          }),
        ),
      false,
    )();
  });
  remove.classList.add('scene-card-danger');
  const closing = el('div', '', 'entry-dialog-actions');
  closing.append(remove, closeButton());
  box.append(actions, closing);
  finish = showCard(anchor, box, { takeFocus: true, returnTo: anchor });
}

/** A new thread on `target`, in a card beside `anchor`. */
export function newComment(anchor: HTMLElement, target: CommentTarget, options: CardOptions) {
  const box = el('div', '', 'entry-dialog comment-card');
  box.setAttribute('role', 'dialog');
  box.dataset.sheet = '';
  const heading = el('h2', 'Comment', 'entry-dialog-name');
  heading.id = `comment-new-${crypto.randomUUID()}`;
  box.setAttribute('aria-labelledby', heading.id);
  box.append(heading);
  if (target.quote) box.append(el('blockquote', target.quote, 'comment-quote'));
  else if (!target.payload) box.append(el('p', 'On the whole part', 'caption'));
  box.append(
    el('p', 'Those who write this work read it, and reviewers read their own.', 'caption'),
  );
  const { box: field, area } = writeBox('Comment');
  area.dataset.first = '';
  const save = el('button', 'Comment', 'btn btn-primary');
  save.type = 'button';
  const id = crypto.randomUUID();
  save.addEventListener('click', async () => {
    if (!area.value.trim()) {
      area.focus();
      return;
    }
    save.disabled = true;
    try {
      await put(options.tenant, id, {
        entry_id: target.entry,
        payload_id: target.payload,
        quote: target.quote,
        content: area.value,
      });
      await options.changed();
      finish(false);
    } catch (error) {
      options.failed(error instanceof Error ? error.message : 'The comment could not be saved.');
    } finally {
      save.disabled = false;
    }
  });
  const actions = el('div', '', 'entry-dialog-actions');
  actions.append(save, closeButton());
  box.append(field, actions);
  const finish = showCard(anchor, box, { takeFocus: true, returnTo: anchor });
}

/**
 * The marks in the margin of `host`: one beside each block that threads are on, saying how many
 * messages they hold, unresolved ones only. Marks drawn before are taken away first. `blockOf`
 * says which block a thread's mark goes beside, by its `data-payload`: by default its own block,
 * and none for a thread on the whole part.
 */
export function drawMarks(
  host: HTMLElement,
  threads: Thread[],
  open: (thread: Thread, mark: HTMLElement) => void,
  blockOf: (thread: Thread) => string | null = (thread) => thread.payload_id,
) {
  for (const old of host.querySelectorAll('.comment-mark')) old.remove();
  const byBlock = new Map<string, Thread[]>();
  for (const thread of threads) {
    const block = blockOf(thread);
    if (thread.resolved || !block) continue;
    byBlock.set(block, [...(byBlock.get(block) ?? []), thread]);
  }
  for (const [payload, on] of byBlock) {
    const id = CSS.escape(payload);
    const block = host.querySelector<HTMLElement>(
      `[data-payload="${id}"], [data-passage-payload="${id}"], [data-scene-payload="${id}"]`,
    );
    if (!block) continue;
    const mark = el('button', '', 'comment-mark');
    mark.type = 'button';
    // The comment icon, and for more than one thread, how many.
    mark.append(svg('quote'));
    if (on.length > 1) mark.append(el('span', String(on.length)));
    // A part's own line holds the threads on the whole part (the review page draws one).
    const where = block.dataset.whole === undefined ? 'this block' : 'this part';
    mark.setAttribute('aria-label', `${countWords(on)} on ${where}. Open`);
    mark.title = countWords(on);
    mark.addEventListener('click', () => {
      const thread = on[0];
      if (!thread) return;
      if (on.length === 1) open(thread, mark);
      else
        openMenu(
          mark,
          on.map((t) => ({
            label: (t.quote ?? t.content).slice(0, 60),
            run: () => open(t, mark),
          })),
          { label: `Comments on ${where}`, sprite: SPRITE },
        );
    });
    block.classList.add('has-comment');
    block.append(mark);
  }
}

/** Every thread of the part, open ones first, in a dialog: each opens its card. */
export function listThreads(
  threads: Thread[],
  names: Map<string, string>,
  open: (thread: Thread) => void,
) {
  const dialog = document.createElement('dialog');
  dialog.className = 'comments-list';
  const heading = el('h2', 'Comments');
  heading.id = `comments-${crypto.randomUUID()}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const body = el('div', '', 'stack-tight');
  if (!threads.length) body.append(el('p', 'No comments on this part yet.', 'caption'));
  const section = (title: string | null, these: Thread[]) => {
    if (!these.length) return;
    if (title) body.append(el('h3', title, 'comments-section'));
    const list = el('ul', '', 'comments-threads');
    for (const thread of these) list.append(item(thread));
    body.append(list);
  };
  const item = (thread: Thread) => {
    const line = el('li');
    const go = el('button', '', 'comments-thread');
    go.type = 'button';
    go.append(
      el('span', names.get(thread.entry_id) ?? 'This part', 'caption'),
      el('span', thread.quote ? `“${thread.quote}”` : thread.content.slice(0, 80)),
      el(
        'span',
        `${thread.author_name} · ${1 + thread.replies.length} ${thread.replies.length ? 'messages' : 'message'}`,
        'caption',
      ),
    );
    go.addEventListener('click', () => {
      closeDialog(dialog);
      open(thread);
    });
    line.append(go);
    return line;
  };
  section(
    null,
    threads.filter((t) => !t.resolved),
  );
  section(
    'Resolved',
    threads.filter((t) => t.resolved),
  );
  const close = el('button', 'Close', 'btn btn-secondary');
  close.type = 'button';
  close.addEventListener('click', () => closeDialog(dialog));
  dialog.append(heading, body, close);
  dialog.addEventListener('close', () => dialog.remove());
  fadeOnDismiss(dialog);
  document.body.append(dialog);
  openDialog(dialog);
}
