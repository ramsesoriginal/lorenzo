import { describe, expect, it, vi } from 'vitest';
import type { Information } from '../../lib/information';

vi.mock('../../lib/api', () => ({ client: {}, blobUrl: vi.fn() }));
vi.mock('../../lib/entityParts', () => ({ renderInfoForm: vi.fn() }));
vi.mock('../../lib/information', () => ({}));

const { readsEpistemic, withKind } = await import('./renderer');

const draft = { title: 'Note', type: 'note', isPublic: false, content: 'Hums.' };

describe('withKind', () => {
  it('sends no kind when the section was left alone (RFC 0029 BL13)', () => {
    const sent = withKind(draft, { kind: () => undefined });

    expect(sent).toEqual(draft);
    expect('epistemicKind' in sent).toBe(false);
  });

  it('sends the kind the author typed', () => {
    expect(withKind(draft, { kind: () => 'rumour' })).toEqual({
      ...draft,
      epistemicKind: 'rumour',
    });
  });

  it('sends null when the author cleared the kind', () => {
    expect(withKind(draft, { kind: () => null })).toEqual({ ...draft, epistemicKind: null });
  });
});

describe('readsEpistemic', () => {
  const info = (kind: string | null) => ({ epistemic_kind: kind }) as Information;

  it('shows nothing where the list offers no knowers', () => {
    expect(readsEpistemic(undefined, info('rumour'))).toBe(false);
  });

  it('shows the section to a viewer who plays a character', () => {
    expect(readsEpistemic([{ entityId: 'c1', name: 'Ashfang' }], info(null))).toBe(true);
  });

  it('shows a kind to a viewer who plays nobody', () => {
    expect(readsEpistemic([], info('rumour'))).toBe(true);
  });

  it('leaves out an empty section: nobody played and no kind', () => {
    expect(readsEpistemic([], info(null))).toBe(false);
  });
});
