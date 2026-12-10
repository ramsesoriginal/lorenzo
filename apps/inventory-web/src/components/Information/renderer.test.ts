import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/api', () => ({ client: {}, blobUrl: vi.fn() }));
vi.mock('../../lib/entityParts', () => ({ renderInfoForm: vi.fn() }));
vi.mock('../../lib/information', () => ({}));

const { withKind } = await import('./renderer');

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
