// A manuscript as the flat, ordered parts a file format needs: headings, texts and pictures (ADR
// 0521). It follows the same walk as the printable export, so a Markdown or Word file has the same
// order, the same numbers and the same selected passages as what is printed.
import { bylineWords } from '../byline-words';
import { dateline } from '../issue-words';
import type { ExportSnapshot } from '../manuscript-export';
import { type Slot, slotOf } from '../slot-words';

export type Part =
  /** `id` is the part's, so a cross-reference to it can link to its heading (ADR 0568). */
  | { kind: 'heading'; depth: number; text: string; id?: string }
  /** An issue's number and in-world date, under its title: "No. 14 · 14 Reaping 1347" (ADR 0545). */
  | { kind: 'dateline'; text: string }
  /** Who wrote the part, in the world, under its heading: "by Orlea Vint" (ADR 0564). */
  | { kind: 'byline'; text: string }
  /** Where a piece of an issue starts, and its place on the page (ADR 0544): the parts placed
   * directly in an Edition. Word sets the Newspaper look's slots by it; Markdown leaves it out. */
  | { kind: 'piece'; slot: Slot }
  | { kind: 'text'; content: string }
  | { kind: 'picture'; mediaType: string; data: string };

type Task = {
  kind: 'entry' | 'payload';
  id: string;
  selected?: string;
  depth: number;
  piece?: boolean;
};

/**
 * What a cross-reference to each part of the export shows (ADR 0568): its number as printed, or its
 * title when it has none. A part that isn't in the export is missing, and shows `??`.
 */
export function partNames(snapshot: ExportSnapshot): Map<string, string> {
  return new Map(snapshot.entries.map((entry) => [entry.id, entry.number || entry.name]));
}

export function exportParts(snapshot: ExportSnapshot): Part[] {
  const entries = new Map(snapshot.entries.map((entry) => [entry.id, entry]));
  const payloads = new Map((snapshot.payloads ?? []).map((payload) => [payload.id, payload]));
  const parts: Part[] = [];
  const pending: Task[] = [{ kind: 'entry', id: snapshot.root_id, depth: 1 }];
  // An entry could in principle be reached again through a coverage; each walk is bounded.
  let steps = 0;
  while (pending.length && steps++ < 100_000) {
    const task = pending.pop();
    if (!task) break;
    if (task.kind === 'payload') {
      const payload = payloads.get(task.id);
      if (!payload) continue;
      if (payload.kind === 'picture')
        parts.push({
          kind: 'picture',
          mediaType: payload.media_type ?? 'image/png',
          data: payload.data ?? '',
        });
      else parts.push({ kind: 'text', content: payload.content ?? '' });
      continue;
    }
    const entry = entries.get(task.id);
    if (!entry) continue;
    if (task.piece) parts.push({ kind: 'piece', slot: slotOf(entry.slot) });
    // A Scene whose title isn't shown is written as part of the text around it (ADR 0552).
    if (task.id === snapshot.root_id || entry.shows_title !== false)
      parts.push({
        kind: 'heading',
        depth: Math.min(task.depth, 6),
        text: `${entry.number ? `${entry.number} ` : ''}${entry.name}`,
        id: entry.id,
      });
    // An issue's dateline, under its title.
    const dated =
      task.id === snapshot.root_id ? dateline(entry.issue_number, entry.issue_date?.name) : '';
    if (dated) parts.push({ kind: 'dateline', text: dated });
    // Under the heading, or at the part's start when it has none.
    if (entry.bylines?.length) parts.push({ kind: 'byline', text: bylineWords(entry.bylines) });
    if (entry.joined)
      parts.push({ kind: 'text', content: 'This section was joined to another section.' });
    for (const element of [...entry.elements].reverse()) {
      // A passage the exporter reads is written in its place, as the rest of the text (ADR 0546).
      if (element.kind === 'passage') {
        for (const block of [...(element.payloads ?? [])].reverse())
          if (!task.selected || block === task.selected)
            pending.push({ kind: 'payload', id: block, depth: task.depth });
        continue;
      }
      if (task.selected && element.id !== task.selected) continue;
      if (element.kind === 'payload')
        pending.push({ kind: 'payload', id: element.id, depth: task.depth });
      else if (element.kind === 'coverage' && element.target_id)
        pending.push({
          kind: 'entry',
          id: element.target_id,
          selected: element.payload_id ?? undefined,
          depth: task.depth + 1,
        });
      else if (element.kind === 'chapter' || element.kind === 'scene_telling')
        pending.push({
          kind: 'entry',
          id: element.id,
          depth: task.depth + 1,
          piece: task.id === snapshot.root_id && entry.kind === 'edition',
        });
      // A slot of alternatives is written as the one it uses, with no trace of the others
      // (ADR 0566).
      else if (element.kind === 'alternatives' && element.chosen_id)
        pending.push({
          kind: 'entry',
          id: element.chosen_id,
          depth: task.depth + 1,
          piece: task.id === snapshot.root_id && entry.kind === 'edition',
        });
    }
  }
  return parts;
}
