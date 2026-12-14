import { parse, render } from '@lorenzo/lorenzoscript';
import { createEditor, type Editor } from '@lorenzo/lorenzoscript-editor';
import { client, LorenzoApiError, loadFile, unwrap } from './api';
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

export async function reviewScreen(
  host: HTMLElement,
  tenant: string,
  edition: string,
  account: string,
) {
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
  let editor: Editor | undefined;
  let reviewerDetails: HTMLDetailsElement | undefined;
  let reviewersOpen = false;
  let input: HTMLTextAreaElement | undefined;
  let select: HTMLSelectElement | undefined;
  // A new thread, or the words of one's own message: a thread's start keeps its block and quote,
  // a reply its thread.
  type Draft = {
    id: string;
    entry: string;
    content: string;
    version?: number;
    parent?: string;
    payload?: string | null;
    quote?: string | null;
  };
  const fresh = (): Draft => ({ id: crypto.randomUUID(), entry: edition, content: '' });
  let draft: Draft = fresh();
  let fingerprint = '';
  let generation = 0;
  let stopped = false;
  let loading = false;
  const urls = new Set<string>();
  const remember = () => {
    if (reviewerDetails) reviewersOpen = reviewerDetails.open;
    if (input) draft.content = input.value;
    if (select) draft.entry = select.value;
  };
  const clear = () => {
    generation++;
    editor?.destroy();
    editor = undefined;
    input = undefined;
    select = undefined;
    for (const url of urls) URL.revokeObjectURL(url);
    urls.clear();
    host.replaceChildren();
    fingerprint = '';
  };
  const fail = (error: unknown) => {
    clear();
    draft = fresh();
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
  const refresh = async () => {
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
      const byId = new Map(data.entries.map((e) => [e.id, e]));
      if (!byId.has(draft.entry)) draft = fresh();
      host.append(
        node('h1', data.book_name),
        node('p', 'Review — manuscript and private notes'),
        exportControls(tenant, edition, true),
      );
      // A note on a part, one press away: the note's target is set and the cursor is in it.
      const addNoteButton = (entry: { id: string; name: string }) => {
        const add = node('button', 'Add note');
        add.type = 'button';
        add.className = 'btn btn-secondary';
        add.setAttribute('aria-label', `Add note on ${entry.name}`);
        add.addEventListener('click', () => {
          draft = { ...draft, entry: entry.id };
          if (select) select.value = entry.id;
          const sheet = document.getElementById('review-composer');
          if (sheet) sheet.dataset.open = 'true';
          document.querySelector('.review-toggle')?.setAttribute('aria-expanded', 'true');
          input?.focus();
        });
        return add;
      };
      const passages: HTMLElement[] = [];
      const article = node('article');
      article.className = 'ls-content';
      host.append(article);
      const pending: (
        | { kind: 'entry'; id: string }
        | { kind: 'text' | 'picture'; content?: string | null; url?: string | null }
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
            article.append(title, addNoteButton(entry));
          } else {
            article.append(addNoteButton(entry));
          }
          if (entry.contents)
            article.append(
              contentsNavigation(
                entry.contents,
                (id) => `#review-entry-${id}`,
                entry.id === edition,
              ),
            );
          for (const el of [...entry.elements].reverse()) pending.push(el);
        } else if (part.kind === 'text') {
          const section = node('section');
          section.innerHTML = render(parse(part.content ?? ''), { externalImages: false });
          article.append(section);
          passages.push(section);
        } else if (part.url) {
          const image = node('img');
          image.alt = 'Manuscript illustration';
          article.append(image);
          const url = await loadFile({ url: part.url });
          if (drawing !== generation || stopped || document.hidden) {
            URL.revokeObjectURL(url);
            return;
          }
          urls.add(url);
          image.src = url;
        }
      }
      article.before(readingCount(article, passages));
      const status = node('p');
      status.setAttribute('role', 'status');
      status.setAttribute('aria-label', 'Review status');
      host.append(
        node('h2', 'Review notes'),
        node(
          'p',
          'Your notes are visible to you and the authors. Save a note before leaving this page.',
        ),
        status,
      );
      for (const thread of data.threads)
        for (const note of [thread, ...thread.replies]) {
          const section = node('section');
          section.className = 'stack-tight';
          section.append(node('h3', byId.get(thread.entry_id)?.name ?? 'Detached writing'));
          section.append(node('p', note.author_name ?? 'Reviewer'));
          const text = node('div');
          text.className = 'ls-content';
          text.innerHTML = render(parse(note.content), { externalImages: false });
          section.append(text);
          if (note.mine && note.author_id === account && byId.has(thread.entry_id))
            section.append(
              action('Edit your note', async () => {
                draft = {
                  id: note.id,
                  entry: thread.entry_id,
                  content: note.content,
                  version: note.version,
                  ...(note === thread
                    ? { payload: thread.payload_id, quote: thread.quote }
                    : { parent: thread.id }),
                };
                if (input && select) {
                  input.value = draft.content;
                  select.value = draft.entry;
                  await editor?.refresh();
                  input.focus();
                }
              }),
            );
          host.append(section);
        }
      // The note composer: beside the writing on a wide screen, a sheet from the bottom on a phone,
      // opened by "Write a note" or by an Add note on a part (ADR 0494, W7).
      const composer = node('section');
      composer.className = 'review-composer';
      composer.dataset.open = 'false';
      composer.id = 'review-composer';
      const toggle = node('button', 'Write a note');
      toggle.type = 'button';
      toggle.className = 'btn btn-primary review-toggle';
      toggle.setAttribute('aria-controls', 'review-composer');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => {
        const open = composer.dataset.open !== 'true';
        composer.dataset.open = String(open);
        toggle.setAttribute('aria-expanded', String(open));
      });
      const closeSheet = node('button', 'Close');
      closeSheet.type = 'button';
      closeSheet.className = 'btn btn-secondary review-close';
      closeSheet.addEventListener('click', () => {
        composer.dataset.open = 'false';
        toggle.setAttribute('aria-expanded', 'false');
      });
      composer.append(
        closeSheet,
        node(
          'p',
          'Your notes are private: only you and the Authors of this library can read them. A note is kept when you choose Save note.',
        ),
      );
      host.append(toggle, composer);
      select = node('select');
      select.setAttribute('aria-label', 'Note on');
      for (const entry of data.entries) {
        const option = node('option', entry.name);
        option.value = entry.id;
        select.append(option);
      }
      select.value = draft.entry;
      composer.append(select);
      input = node('textarea');
      input.setAttribute('aria-label', 'Review note');
      input.value = draft.content;
      composer.append(input);
      editor = createEditor({
        textarea: input,
        layout: 'tabs',
        toolbar: ['bold', 'italic', 'bullets', 'undo', 'redo'],
        render: (source) => render(parse(source), { externalImages: false }),
      });
      composer.append(
        action('Save note', async () => {
          remember();
          status.textContent = 'Saving';
          try {
            if (!draft.content.trim()) {
              status.textContent = 'Write a note first.';
              return;
            }
            await unwrap(
              await client.PUT('/tenants/{tenant_id}/writing/comments/{id}', {
                params: {
                  path: { tenant_id: tenant, id: draft.id },
                  header: draft.version === undefined ? {} : { 'if-match': String(draft.version) },
                },
                body: {
                  entry_id: draft.entry,
                  content: draft.content,
                  parent_id: draft.parent ?? null,
                  payload_id: draft.payload ?? null,
                  quote: draft.quote ?? null,
                },
              }),
            );
            draft = fresh();
            if (input) input.value = '';
            if (select) select.value = edition;
            fingerprint = '';
            await refresh();
          } catch (error) {
            // Revalidate after a failed write so revocation cannot leave private content visible.
            try {
              await read();
              status.textContent =
                error instanceof Error ? error.message : 'The note could not be saved.';
            } catch (accessError) {
              fail(accessError);
            }
          }
        }),
      );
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
                status.textContent = String(error);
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
    draft.content = '';
    clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
  };
  const timer = setInterval(() => void refresh(), 30000);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('lorenzo:sign-out', stop, { once: true });
  window.addEventListener('pagehide', stop, { once: true });
  await refresh();
}
