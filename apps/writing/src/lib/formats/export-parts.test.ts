import { describe, expect, it } from 'vitest';
import type { ExportSnapshot } from '../manuscript-export';
import { exportParts, partNames } from './export-parts';

/** The parts as they read; a heading's part id is checked on its own. */
const shown = (snapshot: ExportSnapshot) =>
  exportParts(snapshot).map((part) => {
    if (part.kind !== 'heading') return part;
    const { id: _, ...rest } = part;
    return rest;
  });
const text = (id: string, content: string) => ({ id, kind: 'description', content });

describe('exportParts', () => {
  it('writes a passage the exporter reads in its place, as the rest of the text', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        {
          id: 'ch',
          name: 'The ferry',
          elements: [
            { id: 'a', kind: 'payload' },
            { id: 'p', kind: 'passage', payloads: ['b', 'c'] },
            { id: 'd', kind: 'payload' },
          ],
        },
      ],
      payloads: [
        text('a', 'Open.'),
        text('b', 'Kept.'),
        text('c', 'Also kept.'),
        text('d', 'End.'),
      ],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'The ferry' },
      { kind: 'text', content: 'Open.' },
      { kind: 'text', content: 'Kept.' },
      { kind: 'text', content: 'Also kept.' },
      { kind: 'text', content: 'End.' },
    ]);
  });

  it('writes a Scene whose title is not shown as part of the text around it', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        {
          id: 'ch',
          name: 'The ferry',
          elements: [
            { id: 'a', kind: 'payload' },
            { id: 'quiet', kind: 'scene_telling' },
            { id: 'named', kind: 'scene_telling' },
          ],
        },
        {
          id: 'quiet',
          name: 'The crossing',
          shows_title: false,
          elements: [{ id: 'b', kind: 'payload' }],
        },
        {
          id: 'named',
          name: 'The landing',
          shows_title: true,
          elements: [{ id: 'c', kind: 'payload' }],
        },
      ],
      payloads: [text('a', 'Open.'), text('b', 'Across.'), text('c', 'Ashore.')],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'The ferry' },
      { kind: 'text', content: 'Open.' },
      { kind: 'text', content: 'Across.' },
      { kind: 'heading', depth: 2, text: 'The landing' },
      { kind: 'text', content: 'Ashore.' },
    ]);
    // Exported on its own, a Scene keeps its name as the file's title.
    expect(shown({ ...snapshot, root_id: 'quiet' })[0]).toEqual({
      kind: 'heading',
      depth: 1,
      text: 'The crossing',
    });
  });
});

describe('exportParts, bylines (ADR 0564)', () => {
  it('writes a part’s bylines under its heading, and at its start when it has none', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        {
          id: 'ch',
          name: 'Whispers',
          elements: [
            { id: 'a', kind: 'payload' },
            { id: 'quiet', kind: 'scene_telling' },
          ],
          bylines: [{ entity_id: 'o', name: 'Orlea Vint' }, { name: 'The Editor' }],
        },
        {
          id: 'quiet',
          name: 'Unsigned title',
          shows_title: false,
          elements: [{ id: 'b', kind: 'payload' }],
          bylines: [{ name: 'A friend of the paper' }],
        },
      ],
      payloads: [text('a', 'Gossip.'), text('b', 'More.')],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'Whispers' },
      { kind: 'byline', text: 'by Orlea Vint and The Editor' },
      { kind: 'text', content: 'Gossip.' },
      { kind: 'byline', text: 'by A friend of the paper' },
      { kind: 'text', content: 'More.' },
    ]);
  });
});

describe('exportParts, newspaper pieces (ADR 0544)', () => {
  it('marks where each piece of an Edition starts, with its slot, and nothing below it', () => {
    const snapshot = {
      root_id: 'ed',
      entries: [
        {
          id: 'ed',
          name: 'The Crier',
          kind: 'edition',
          elements: [
            { id: 'lead', kind: 'chapter' },
            { id: 'plain', kind: 'chapter' },
          ],
        },
        {
          id: 'lead',
          name: 'Fire',
          kind: 'chapter',
          slot: 'lead',
          elements: [{ id: 'inner', kind: 'scene_telling' }],
        },
        { id: 'inner', name: 'At dawn', kind: 'scene_telling', slot: 'box', elements: [] },
        { id: 'plain', name: 'Weather', kind: 'chapter', slot: null, elements: [] },
      ],
      payloads: [],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'The Crier' },
      { kind: 'piece', slot: 'lead' },
      { kind: 'heading', depth: 2, text: 'Fire' },
      { kind: 'heading', depth: 3, text: 'At dawn' },
      { kind: 'piece', slot: 'column' },
      { kind: 'heading', depth: 2, text: 'Weather' },
    ]);
  });

  it('marks no pieces in a chapter exported on its own', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        { id: 'ch', name: 'One', kind: 'chapter', elements: [{ id: 'sc', kind: 'chapter' }] },
        { id: 'sc', name: 'Two', kind: 'chapter', slot: 'lead', elements: [] },
      ],
      payloads: [],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot).some((part) => part.kind === 'piece')).toBe(false);
  });
});

describe('exportParts, an issue (ADR 0545)', () => {
  it('writes the issue’s dateline under its title, before its byline', () => {
    const snapshot = {
      root_id: 'ed',
      entries: [
        {
          id: 'ed',
          name: 'The Crier',
          kind: 'edition',
          issue_number: 14,
          issue_date: { entity_id: 'd', name: '14 Reaping 1347' },
          elements: [{ id: 'ch', kind: 'chapter' }],
          bylines: [{ name: 'The Editor' }],
        },
        { id: 'ch', name: 'Fire', issue_number: 3, elements: [{ id: 'a', kind: 'payload' }] },
      ],
      payloads: [text('a', 'Smoke.')],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot).filter((part) => part.kind !== 'piece')).toEqual([
      { kind: 'heading', depth: 1, text: 'The Crier' },
      { kind: 'dateline', text: 'No. 14 · 14 Reaping 1347' },
      { kind: 'byline', text: 'by The Editor' },
      { kind: 'heading', depth: 2, text: 'Fire' },
      { kind: 'text', content: 'Smoke.' },
    ]);
  });

  it('writes no dateline for an issue with neither', () => {
    const snapshot = {
      root_id: 'ed',
      entries: [{ id: 'ed', name: 'The Crier', kind: 'edition', elements: [] }],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([{ kind: 'heading', depth: 1, text: 'The Crier' }]);
  });

  it('writes a slot of alternatives as the one it uses, with no trace of the others', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        {
          id: 'ch',
          name: 'The ferry',
          elements: [
            { id: 'a', kind: 'payload' },
            { id: 'slot', kind: 'alternatives', alternatives: ['night', 'day'], chosen_id: 'day' },
          ],
        },
        {
          id: 'slot',
          name: 'The crossing',
          kind: 'alternatives',
          elements: [
            { id: 'night', kind: 'scene_telling' },
            { id: 'day', kind: 'scene_telling' },
          ],
        },
        { id: 'night', name: 'By night', elements: [{ id: 'b', kind: 'payload' }] },
        { id: 'day', name: 'By day', elements: [{ id: 'c', kind: 'payload' }] },
      ],
      payloads: [text('a', 'Open.'), text('b', 'In the dark.'), text('c', 'In the sun.')],
    } as unknown as ExportSnapshot;
    expect(shown(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'The ferry' },
      { kind: 'text', content: 'Open.' },
      { kind: 'heading', depth: 2, text: 'By day' },
      { kind: 'text', content: 'In the sun.' },
    ]);
  });

  it('names each heading by its part, and each part by its number or title (ADR 0568)', () => {
    const snapshot = {
      root_id: 'ch',
      entries: [
        {
          id: 'ch',
          name: 'The ferry',
          number: '3',
          elements: [{ id: 's', kind: 'scene_telling' }],
        },
        { id: 's', name: 'The landing', elements: [] },
      ],
      payloads: [],
    } as unknown as ExportSnapshot;
    expect(exportParts(snapshot).map((part) => part.kind === 'heading' && part.id)).toEqual([
      'ch',
      's',
    ]);
    expect(partNames(snapshot)).toEqual(
      new Map([
        ['ch', '3'],
        ['s', 'The landing'],
      ]),
    );
  });
});
