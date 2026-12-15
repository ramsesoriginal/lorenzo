// Cross-references in Writing (ADR 0568, X2): `[[#id]]` names a part of the work by its id, and
// shows the part's number as the work prints it, or its title where it has no number. Every place
// that draws the work resolves it against the parts the page holds: the rail's, in reading order,
// with the numbers of the reader's own tree. One the work doesn't have is marked in Write, and is
// `??` in Read and print, without a mark.
import type { Completion } from '@lorenzo/lorenzoscript-editor';
import { writingAddress } from './composition';

/** A part a cross-reference can name: a Chapter, or a Scene where it is told. */
export type WorkPart = { id: string; name: string; number?: string; level: number };

/** Where a cross-reference to a part the work doesn't have leads: nowhere. */
export const MISSING_PART = '#part-missing';
export const MISSING_TIP = 'This part isn’t in this work';

let shown: { tenant: string; work: string; parts: WorkPart[]; byId: Map<string, WorkPart> } | null =
  null;
const listeners = new Set<() => void>();

/** The parts of the work the page shows, in reading order; texts drawn already are drawn again. */
export function setWorkParts(tenant: string, work: string, parts: WorkPart[]) {
  const same =
    shown?.tenant === tenant &&
    shown.work === work &&
    shown.parts.map(key).join('\n') === parts.map(key).join('\n');
  shown = { tenant, work, parts, byId: new Map(parts.map((part) => [part.id, part])) };
  if (!same) for (const listener of listeners) listener();
}
const key = (part: WorkPart) => `${part.id} ${part.number ?? ''} ${part.name}`;

/** Called when the parts change: a part renumbered or renamed changes what names it. */
export function onWorkParts(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The parts the page holds, in reading order, or none off a work's page. */
export const workParts = () => shown?.parts ?? [];

/** The parts, once the page has read them: `[[#` typed before the rail's first read waits for it,
 * a moment at most, rather than offering nothing (ADR 0568). */
export function readParts(wait = 2000): Promise<WorkPart[]> {
  if (shown) return Promise.resolve(shown.parts);
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      stop();
      resolve(workParts());
    };
    const timer = setTimeout(done, wait);
    const stop = onWorkParts(done);
  });
}

/** What a part is called where it is offered: its number and title, or its title. */
export const partLabel = (part: WorkPart) =>
  part.number ? `${part.number} · ${part.name}` : part.name;

/**
 * What a cross-reference to `id` shows and where it leads, for the renderer: the part's number or
 * title, and its page. One the work doesn't have leads nowhere, and says so. Until the page knows
 * the work's parts, nothing is resolved.
 */
export function resolvePart(tenant: string, id: string) {
  if (!shown || shown.tenant !== tenant) return null;
  const part = shown.byId.get(id);
  if (!part) return { href: MISSING_PART, text: '??', title: MISSING_TIP };
  return {
    href: writingAddress(tenant, id),
    text: part.number ?? part.name,
    title: part.number ? `${part.number} ${part.name}` : part.name,
  };
}

/** The parts to offer after `[[#`, those whose number or title has the words typed after `#`. */
export function partCompletions(query: string): Completion[] {
  if (!query.startsWith('#')) return [];
  const words = query.slice(1).trim().toLowerCase();
  return workParts()
    .filter(
      (part) =>
        !words ||
        part.name.toLowerCase().includes(words) ||
        (part.number ?? '').toLowerCase().startsWith(words),
    )
    .map((part) => ({ label: partLabel(part), insert: `#${part.id}` }));
}

/** Read and print show a cross-reference the work doesn't have as its words, or `??`, unmarked. */
export function unmarkMissing(root: ParentNode) {
  for (const link of root.querySelectorAll<HTMLAnchorElement>(`a.ls-part[href="${MISSING_PART}"]`))
    link.replaceWith(link.textContent ?? '??');
}

let linkHere: (() => void) | null = null;

/** "Link to a part…" for the text written in last: the palette's runs it (ADR 0568). */
export function linkPartHere(open: () => void) {
  linkHere = open;
}

/** "Link to a part…" in the palette, for the text written in last, if any. */
export const linkPartCommand = () => linkHere;
