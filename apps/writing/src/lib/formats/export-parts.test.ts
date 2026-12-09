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
});
