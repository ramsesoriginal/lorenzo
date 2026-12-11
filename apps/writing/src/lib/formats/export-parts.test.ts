import { describe, expect, it } from 'vitest';
import type { ExportSnapshot } from '../manuscript-export';
import { exportParts } from './export-parts';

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
    expect(exportParts(snapshot)).toEqual([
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
    expect(exportParts(snapshot)).toEqual([
      { kind: 'heading', depth: 1, text: 'The ferry' },
      { kind: 'text', content: 'Open.' },
      { kind: 'text', content: 'Across.' },
      { kind: 'heading', depth: 2, text: 'The landing' },
      { kind: 'text', content: 'Ashore.' },
    ]);
    // Exported on its own, a Scene keeps its name as the file's title.
    expect(exportParts({ ...snapshot, root_id: 'quiet' })[0]).toEqual({
      kind: 'heading',
      depth: 1,
      text: 'The crossing',
    });
  });
});
