import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';
import { renderReview } from '@lorenzo/repo-ui';
import '@lorenzo/repo-ui/repo-ui.css';
import { client, unwrap } from './api';
import { API_BASE_URL } from './config';
import { draftKey, readDrafts } from './drafts';
import type { ApplyRepositoryUpdate } from './repository-comparison';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '') => {
  const element = document.createElement(tag);
  element.textContent = text;
  return element;
};

type Value = Record<string, unknown>;
const record = (value: unknown): Value =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Value) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

function describeBlocks(row: Value): string[] {
  return list(row.payloads).map((item) => {
    const payload = record(item);
    const fields = record(payload.fields);
    if (payload.kind === 'description') return String(fields.content ?? '');
    if (payload.kind === 'picture') return `Picture · ${fields.file_type ?? 'image'}`;
    if (payload.kind === 'document') return `Attachment · ${fields.filename ?? 'document'}`;
    return String(fields.value ?? 'Number');
  });
}

// An entry's restricted passages (ADR 0546): each one's place and its text. Their readers are
// never compared: an update keeps the ones chosen here, and a new passage starts with none.
function describePassages(value: unknown[], names: Record<string, string>): string {
  if (!value.length) return 'No restricted passages';
  return value
    .map((item) => {
      const passage = record(item);
      const place = passage.before
        ? `Before ${names[String(passage.before)] ?? 'Writing element'}`
        : 'At the end';
      return [
        `${names[String(passage.id)] ?? 'Restricted passage'} · ${place}`,
        ...describeBlocks(passage),
      ].join('\n\n');
    })
    .join('\n\n');
}

function describeComposition(value: unknown, names: Record<string, string>): string {
  if (value === null || value === undefined) return 'Not present';
  if (Array.isArray(value)) return describePassages(value, names);
  const row = record(value);
  const name = (id: unknown) => names[String(id)] ?? 'Writing element';
  if ('bundle' in row) {
    return [
      String(row.name),
      describeComposition(row.bundle, names),
      describeComposition(row.structure, names),
      ...(list(row.passages).length ? [describePassages(list(row.passages), names)] : []),
    ].join('\n\n');
  }
  if ('payloads' in row) {
    return [String(row.title ?? 'Writing'), ...describeBlocks(row)].join('\n\n');
  }
  const lines: string[] = [];
  if (row.book) lines.push(`Edition of ${name(row.book)}`);
  const placement = record(row.placement);
  if (placement.parent) {
    lines.push(`Inside ${name(placement.parent)} · position ${Number(placement.position) + 1}`);
    if (placement.before) lines.push(`Before ${name(placement.before)}`);
  } else if (list(row.kinds).some((kind) => kind === 'chapter' || kind === 'scene_telling')) {
    lines.push('Unassigned draft');
  }
  const telling = record(row.telling);
  if (telling.scene) {
    lines.push(
      `${telling.shared ? 'Uses the shared writing of' : 'Independent telling of'} ${name(telling.scene)}`,
    );
    if (telling.viewpoint) lines.push(`Viewpoint: ${name(telling.viewpoint)}`);
  }
  if (list(row.kinds).includes('carrier')) {
    const coverage = list(row.coverage);
    lines.push(coverage.length ? 'Covers, in order:' : 'No covered writing');
    for (const item of coverage) {
      const covered = record(item);
      lines.push(
        `• ${name(covered.entry ?? covered.payload)}${covered.before ? `, before ${name(covered.before)}` : ''}`,
      );
    }
  }
  const redirect = record(row.redirect);
  if (redirect.destination) lines.push(`Joined into ${name(redirect.destination)}`);
  const numbering = record(row.numbering);
  if (Object.keys(numbering).length) {
    lines.push(numbering.enabled ? 'Chapter numbering enabled' : 'Chapter numbering disabled');
    if (numbering.unnumbered) lines.push('This Chapter is unnumbered');
    if (numbering.override !== null && numbering.override !== undefined)
      lines.push(`Chapter number: ${numbering.override}`);
    if (numbering.restart) lines.push('Starts a numbering sequence');
    if (numbering.end) lines.push('Ends a numbering sequence');
    for (const [index, item] of list(numbering.levels).entries()) {
      const level = record(item);
      const styles: Record<string, string> = {
        decimal: '1, 2, 3',
        roman: 'I, II, III',
        roman_lower: 'i, ii, iii',
        alphabetic: 'A, B, C',
        alphabetic_lower: 'a, b, c',
      };
      lines.push(
        `Level ${index + 1}: ${styles[String(level.style)] ?? 'Numbers'}, starting at ${level.start}`,
      );
      lines.push(
        level.restart_per_parent ? 'Restarts within each parent' : 'Continues across parents',
      );
      lines.push(level.include_parents ? 'Includes parent numbers' : 'Omits parent numbers');
    }
  }
  const contents = record(row.contents);
  if (Object.keys(contents).length) {
    lines.push(contents.included ? 'Included in contents' : 'Excluded from contents');
    if (contents.role !== 'chapter') lines.push(`Special Chapter: ${contents.role}`);
    if (contents.enabled)
      lines.push(`Contents through ${contents.depth} levels · ${contents.template}`);
    else lines.push('Generated contents disabled');
  }
  return lines.join('\n') || 'No additional structure';
}

const fieldLabels = {
  bundle: 'Writing',
  entry: 'Entry',
  structure: 'Composition',
  passages: 'Restricted passages',
} as const;

export function compositionReview(tenant: string, id: string, apply?: ApplyRepositoryUpdate) {
  // Updates are a dialog opened from a button (ADR 0494, W6); the panel inside is what it was.
  const host = node('div');
  const open = node('button', 'Composition updates');
  open.type = 'button';
  open.className = 'btn btn-secondary';
  open.setAttribute('aria-haspopup', 'dialog');
  const dialog = node('dialog');
  const heading = node('h2', 'Composition updates');
  heading.id = `updates-${crypto.randomUUID()}`;
  dialog.setAttribute('aria-labelledby', heading.id);
  const panel = node('div');
  panel.className = 'stack-tight';
  const check = node('button', 'Review composition updates');
  check.type = 'button';
  check.className = 'btn btn-secondary';
  const status = node('p');
  status.setAttribute('role', 'status');
  const result = node('div');
  panel.append(
    node(
      'p',
      'Review connected writing and structure together. Choose the changes to accept; other writing stays as it is. Attachments are compared by content; previews are not shown.',
    ),
    check,
    status,
    result,
  );
  check.addEventListener('click', async () => {
    check.disabled = true;
    result.replaceChildren();
    status.textContent = 'Comparing the composition…';
    try {
      const comparison = await unwrap(
        await client.GET('/tenants/{tenant_id}/writing/entries/{id}/repository-updates', {
          params: { path: { tenant_id: tenant, id } },
        }),
      );
      if (!panel.isConnected || !dialog.open) return;
      const choices: Record<string, 'local' | 'upstream'> = {};
      const accept = node('button', 'Apply selected updates');
      accept.type = 'button';
      accept.className = 'btn btn-primary';
      accept.disabled = true;
      result.append(
        renderReview(
          comparison.rows.map((row) => ({
            id: row.id,
            label: `${row.name} — ${fieldLabels[row.field]}`,
            note:
              row.state === 'removed'
                ? 'Removed from the repository. Your writing is retained.'
                : !row.selectable
                  ? 'Removed locally. Copy it explicitly through the repository review to restore it.'
                  : !row.baseline_known
                    ? 'The original composition was not recorded. Taking the repository version explicitly replaces the version shown here.'
                    : row.state === 'conflict'
                      ? 'Both versions changed differently.'
                      : undefined,
            ...(row.selectable ? { choice: { chosen: null } } : {}),
            change: {
              kind: 'value' as const,
              was: row.baseline_known
                ? row.base === null
                  ? 'Not present'
                  : describeComposition(row.base, comparison.names)
                : 'Original not recorded',
              mine: describeComposition(row.local, comparison.names),
              theirs: describeComposition(row.upstream, comparison.names),
            },
          })),
          {
            mode: 'choose',
            onChoose: (key, side) => {
              choices[key] = side === 'mine' ? 'local' : 'upstream';
              accept.disabled = false;
            },
            words: { was: 'Original copy', mine: 'Your saved writing', theirs: 'Repository' },
          },
        ),
      );
      status.textContent = comparison.rows.length
        ? 'Choose what to keep and what to take.'
        : 'No composition updates to review.';
      // Select all clean ticks the changes only the repository made, and nothing else; it never
      // applies them (ADR 0494, Q6).
      const clean = comparison.rows.filter(
        (row) => row.selectable && row.baseline_known && row.state === 'upstream',
      );
      if (clean.length) {
        const all = node('button', 'Select all clean');
        all.type = 'button';
        all.className = 'btn btn-secondary';
        all.addEventListener('click', () => {
          for (const row of clean) {
            const radio = result.querySelector<HTMLInputElement>(
              `[data-review-item="${CSS.escape(row.id)}"] input[type=radio][value=theirs]`,
            );
            if (radio && !radio.checked) {
              radio.checked = true;
              radio.dispatchEvent(new Event('change'));
            }
          }
          status.textContent = `${clean.length} clean ${clean.length === 1 ? 'change' : 'changes'} selected. Nothing is applied until you choose Apply selected updates.`;
        });
        result.append(all);
      }
      if (comparison.rows.some((row) => row.selectable)) result.append(accept);
      accept.addEventListener('click', async () => {
        accept.disabled = true;
        check.disabled = true;
        try {
          const action = async () => {
            const me = await unwrap(await client.GET('/me'));
            for (const entry of comparison.affected_entries) {
              if ((await readDrafts(draftKey(API_BASE_URL, me.id, tenant, entry))).length) {
                throw new Error(
                  'There is unsaved writing in this composition. Save or recover it before accepting updates.',
                );
              }
            }
            await unwrap(
              await client.POST('/tenants/{tenant_id}/writing/entries/{id}/repository-updates', {
                params: {
                  path: { tenant_id: tenant, id },
                  header: { 'if-match': comparison.version },
                },
                body: { choices },
              }),
            );
          };
          if (apply) await apply(action, { composition: true });
          else {
            await action();
            location.reload();
          }
        } catch (error) {
          status.textContent =
            error instanceof Error ? error.message : 'The updates could not be applied.';
          accept.disabled = false;
          check.disabled = false;
        }
      });
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : 'The composition could not be compared.';
    } finally {
      check.disabled = false;
    }
  });
  dialog.addEventListener('close', () => {
    result.replaceChildren();
    status.textContent = '';
  });
  const close = node('button', 'Close');
  close.type = 'button';
  close.className = 'btn btn-secondary';
  close.addEventListener('click', () => closeDialog(dialog));
  dialog.append(heading, panel, close);
  fadeOnDismiss(dialog);
  open.addEventListener('click', () => openDialog(dialog));
  host.append(open, dialog);
  return host;
}
