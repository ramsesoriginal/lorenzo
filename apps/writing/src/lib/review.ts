import { parse, render } from '@lorenzo/lorenzoscript';
import { client, LorenzoApiError, loadFile, unwrap } from './api';
import { drawMarks, listThreads, newComment, openThread, type Thread, targetOf } from './comments';
import { contentsNavigation } from './contents';
import { exportControls } from './manuscript-export';
import { numberedTitle } from './numbering';
import { readingCount } from './word-count';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
};
const action = (label: string, run: () => Promise<void>) => {
  const b = node('button', label);
  b.type = 'button';
  b.className = 'btn btn-secondary';
  b.addEventListener('click', () => {
    b.disabled = true;
    void run().finally(() => {
      b.disabled = false;
    });
  });
  return b;
};
export const reviewAddress = (tenant: string, edition: string) =>
  `/?${new URLSearchParams({ tenant, review: edition })}`;

export async function reviewScreen(host: HTMLElement, tenant: string, edition: string) {
  const path = { tenant_id: tenant, edition_id: edition };
  // The review, and the comment threads this person reads on it (ADR 0567).
  const read = async () => {
    const review = await unwrap(
      await client.GET('/tenants/{tenant_id}/writing/reviews/{edition_id}', { params: { path } }),
    );
    const { threads } = await unwrap(
      await client.GET('/tenants/{tenant_id}/writing/entries/{id}/comments', {
        params: { path: { tenant_id: tenant, id: edition } },
      }),
    );
    return { ...review, threads };
  };
  let reviewerDetails: HTMLDetailsElement | undefined;
  let reviewersOpen = false;
  let threads: Thread[] = [];
  let article: HTMLElement | undefined;
  let status: HTMLElement | undefined;
  let fingerprint = '';
  let generation = 0;
  let stopped = false;
  let loading = false;
  const urls = new Set<string>();
  const remember = () => {
    if (reviewerDetails) reviewersOpen = reviewerDetails.open;
  };
  const clear = () => {
    generation++;
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    host.replaceChildren();
    article = undefined;
    status = undefined;
    fingerprint = '';
  };
  const fail = (error: unknown) => {
    clear();
    // A review that was closed to this person is one sentence, not an error to decode.
    const message = node(
      'p',
      error instanceof LorenzoApiError && [401, 403, 404].includes(error.status)
        ? 'This review is no longer open to you. Ask the Author who shared it if you need it again.'
        : error instanceof Error
          ? error.message
          : 'This review is no longer available.',
    );
    message.setAttribute('role', 'alert');
    host.append(message);
  };

  // Comments (ADR 0567, C3): a thread's mark is beside its block, or on its part's line when it
  // is on the whole part or its block is no longer in the review; the card is Write's.
  const blockOf = (thread: Thread) => {
    const has = (key: string) =>
      article?.querySelector(`[data-payload="${CSS.escape(key)}"]`) ? key : null;
    return (
      (thread.payload_id && has(thread.payload_id)) ||
      has(`part-${thread.entry_id}`) ||
      `part-${edition}`
    );
  };
  const markOf = (thread: Thread) =>
    article?.querySelector<HTMLElement>(
      `[data-payload="${CSS.escape(blockOf(thread))}"] > .comment-mark`,
    ) ?? null;
  const options = {
    tenant,
    changed: async () => {
      // A read already under way would answer from before the change: it ends first.
      while (loading) await new Promise((resolve) => setTimeout(resolve, 50));
      fingerprint = '';
      await refresh(true);
      return threads;
    },
    anchorOf: (thread: Thread) =>
      markOf(thread) ??
      article?.querySelector<HTMLElement>(`[data-payload="${CSS.escape(blockOf(thread))}"]`) ??
      host,
    failed: (message: string) => {
      if (status) status.textContent = message;
    },
  };
  const open = (thread: Thread) => {
    const anchor = options.anchorOf(thread);
    anchor.scrollIntoView({ block: 'nearest' });
    openThread(anchor, thread, options);
  };

  // Comment on the words selected in the text, from the button beside them or Ctrl+Alt+M.
  const commentButton = node('button', 'Comment');
  commentButton.type = 'button';
  commentButton.className = 'btn btn-primary review-comment';
  commentButton.hidden = true;
  commentButton.setAttribute('aria-keyshortcuts', 'Control+Alt+M');
  const selected = () => {
    const selection = document.getSelection();
    if (!article || !selection?.rangeCount || selection.isCollapsed) return null;
    const range = selection.getRangeAt(0);
    const start =
      range.startContainer instanceof Element
        ? range.startContainer
        : range.startContainer.parentElement;
    const section = start?.closest<HTMLElement>('section[data-payload]');
    if (!section || !article.contains(section)) return null;
    return { range, section, target: targetOf(section, edition, selection.toString()) };
  };
  const commentOnSelection = () => {
    const at = selected();
    if (!at) return false;
    commentButton.hidden = true;
    newComment(at.section, at.target, options);
    return true;
  };
  // Pressed, it keeps the selection: the words are read when it is let go.
  commentButton.addEventListener('mousedown', (event) => event.preventDefault());
  commentButton.addEventListener('click', () => void commentOnSelection());
  const onSelection = () => {
    const at = selected();
    commentButton.hidden = !at;
    if (!at) return;
    const box = at.range.getBoundingClientRect();
    commentButton.style.top = `${Math.max(8, box.top - 44)}px`;
    commentButton.style.left = `${Math.max(8, Math.min(box.left, innerWidth - 120))}px`;
  };
  const onKey = (event: KeyboardEvent) => {
    if (!(event.ctrlKey && event.altKey && event.key.toLowerCase() === 'm')) return;
    if (commentOnSelection()) event.preventDefault();
  };
  document.body.append(commentButton);
  document.addEventListener('selectionchange', onSelection);
  document.addEventListener('keydown', onKey);

  const refresh = async (asked = false) => {
    // A thread's card being written in isn't drawn away under the person writing.
    if (!asked && document.querySelector('.comment-card')) return;
    if (stopped || document.hidden || loading) return;
    loading = true;
    const started = generation;
    try {
      const data = await read();
      if (stopped || document.hidden || started !== generation) return;
      const next = JSON.stringify(data);
      if (next === fingerprint) return;
      remember();
      clear();
      const drawing = generation;
      fingerprint = next;
      threads = data.threads;
      const byId = new Map(data.entries.map((e) => [e.id, e]));
      status = node('p');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-label', 'Review status');
      const list = node('button', 'Comments');
      list.type = 'button';
      list.className = 'btn btn-secondary';
      list.addEventListener('click', () =>
        listThreads(threads, new Map(data.entries.map((e) => [e.id, e.name])), open),
      );
      // Comments and Export side by side, under the words that say what the page is.
      const actions = node('div');
      actions.className = 'row';
      actions.append(list, exportControls(tenant, edition, true));
      host.append(
        node('h1', data.book_name),
        node('p', 'Review — manuscript and comments'),
        node(
          'p',
          'Select words to comment on them. Your comments are read by you and those who write this work; no other reviewer reads them.',
        ),
        actions,
        status,
      );
      // A part's own line: its Comment, for a thread on the whole part, and that thread's mark.
      const partLine = (entry: { id: string; name: string }) => {
        const line = node('div');
        line.className = 'review-part';
        line.dataset.payload = `part-${entry.id}`;
        line.dataset.whole = '';
        const add = node('button', 'Comment');
        add.type = 'button';
        add.className = 'btn btn-text';
        add.setAttribute('aria-label', `Comment on ${entry.name}`);
        add.addEventListener('click', () =>
          newComment(add, { entry: entry.id, payload: null, quote: null }, options),
        );
        line.append(add);
        return line;
      };
      // A cross-reference names a part by its number as printed, or its title (ADR 0568); one that
      // isn't in this review reads `??`, as print shows it.
      const partOf = (id: string) => {
        const entry = byId.get(id);
        if (!entry) return null;
        return {
          href: entry.id === edition ? '#' : `#review-entry-${entry.id}`,
          text: entry.number ?? entry.name,
          title: numberedTitle(entry.name, entry.number),
        };
      };
      const passages: HTMLElement[] = [];
      const text = node('article');
      text.className = 'ls-content';
      article = text;
      host.append(text);
      const pending: (
        | { kind: 'entry'; id: string }
        | {
            kind: 'text' | 'picture';
            id: string;
            owner: string;
            content?: string | null;
            url?: string | null;
          }
      )[] = [{ kind: 'entry', id: edition }];
      while (pending.length) {
        const part = pending.pop();
        if (!part) continue;
        if (part.kind === 'entry') {
          const entry = byId.get(part.id);
          if (!entry) continue;
          if (entry.id !== edition) {
            // A Scene whose title isn't shown reads as part of the text around it (ADR 0552).
            const title =
              entry.shows_title === false
                ? node('span')
                : node('h2', numberedTitle(entry.name, entry.number));
            title.id = `review-entry-${entry.id}`;
            text.append(title, partLine(entry));
          } else {
            text.append(partLine(entry));
          }
          if (entry.contents)
            text.append(
              contentsNavigation(
                entry.contents,
                (id) => `#review-entry-${id}`,
                entry.id === edition,
              ),
            );
          for (const el of [...entry.elements].reverse())
            pending.push(
              el.kind === 'entry'
                ? { kind: 'entry', id: el.id }
                : { ...el, kind: el.kind, owner: entry.id },
            );
        } else if (part.kind === 'text') {
          // A block: what a comment on its words is on, in the part it is listed in.
          const section = node('section');
          section.className = 'review-text';
          section.dataset.payload = part.id;
          section.dataset.telling = part.owner;
          section.innerHTML = render(parse(part.content ?? ''), {
            externalImages: false,
            resolve: { part: partOf },
          });
          text.append(section);
          passages.push(section);
        } else if (part.url) {
          const image = node('img');
          image.alt = 'Manuscript illustration';
          text.append(image);
          const url = await loadFile({ url: part.url });
          if (drawing !== generation || stopped || document.hidden) {
            URL.revokeObjectURL(url);
            return;
          }
          urls.add(url);
          image.src = url;
        }
      }
      text.before(readingCount(text, passages));
      drawMarks(text, threads, (thread, mark) => openThread(mark, thread, options), blockOf);
      if (data.can_manage) {
        const details = node('details');
        details.open = reviewersOpen;
        reviewerDetails = details;
        details.append(node('summary', 'Reviewers'));
        const body = node('div');
        body.className = 'stack-tight';
        details.append(body);
        host.append(details);
        const people = await unwrap(
          await client.GET('/tenants/{tenant_id}/writing/reviews/{edition_id}/reviewers', {
            params: { path },
          }),
        );
        if (drawing !== generation || stopped || document.hidden) return;
        body.append(node('p', 'This Edition only. Other Editions stay private.'));
        const address = node('a', 'Review address');
        address.href = reviewAddress(tenant, edition);
        body.append(address);
        for (const person of people) {
          const row = node('p', `${person.name} `);
          row.append(
            action('Revoke review access', async () => {
              try {
                await unwrap(
                  await client.DELETE(
                    '/tenants/{tenant_id}/writing/reviews/{edition_id}/reviewers/{reviewer_id}',
                    { params: { path: { ...path, reviewer_id: person.user_id } } },
                  ),
                );
                fingerprint = '';
                await refresh();
              } catch (error) {
                if (status) status.textContent = String(error);
              }
            }),
          );
          body.append(row);
        }
        const email = node('input');
        email.type = 'email';
        email.className = 'text-input';
        email.setAttribute('aria-label', 'Reviewer email');
        body.append(email);
        body.append(
          action('Add reviewer', async () => {
            try {
              const person = await unwrap(
                await client.GET('/users/by-email/{email}', {
                  params: { path: { email: email.value.trim() } },
                }),
              );
              await unwrap(
                await client.PUT(
                  '/tenants/{tenant_id}/writing/reviews/{edition_id}/reviewers/{reviewer_id}',
                  { params: { path: { ...path, reviewer_id: person.id } } },
                ),
              );
              fingerprint = '';
              await refresh();
            } catch (error) {
              if (status)
                status.textContent =
                  error instanceof Error ? error.message : 'The reviewer could not be added.';
            }
          }),
        );
      }
    } catch (error) {
      if (started === generation || fingerprint) fail(error);
    } finally {
      loading = false;
    }
  };
  const visibility = () => {
    if (document.hidden) {
      remember();
      clear();
    } else void refresh();
  };
  const stop = () => {
    stopped = true;
    clear();
    clearInterval(timer);
    commentButton.remove();
    document.removeEventListener('visibilitychange', visibility);
    document.removeEventListener('selectionchange', onSelection);
    document.removeEventListener('keydown', onKey);
  };
  const timer = setInterval(() => void refresh(), 30000);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('lorenzo:sign-out', stop, { once: true });
  window.addEventListener('pagehide', stop, { once: true });
  await refresh();
}
