import { beforeEach, describe, expect, it, vi } from 'vitest';

// Unit tests run without a DOM, so the DOM helpers are small stand-ins that record what is placed.
type Node = { tag: string; children: unknown[]; append: (...c: unknown[]) => void };
const node = (tag: string): Node => {
  const n: Node = { tag, children: [], append: (...c) => n.children.push(...c) };
  return n;
};
const { save, section, kind } = vi.hoisted(() => ({
  save: vi.fn(),
  section: vi.fn(),
  kind: { value: undefined as string | null | undefined },
}));
let submitHandler: ((e: { preventDefault: () => void }) => Promise<void>) | undefined;

vi.mock('./api', () => ({ client: {}, unwrap: vi.fn(), blobUrl: vi.fn() }));
vi.mock('./learning', () => ({ informationLearning: vi.fn() }));
vi.mock('@lorenzo/lorenzoscript-editor', () => ({ createEditor: vi.fn(), DEFAULT_TOOLBAR: [] }));
vi.mock('./dom', () => ({
  el: (tag: string) => {
    const n = node(tag) as Node & Record<string, unknown>;
    if (tag === 'form') {
      n.addEventListener = (_: string, h: typeof submitHandler) => {
        submitHandler = h;
      };
      n.reportValidity = () => true;
    }
    return n;
  },
  field: () => ({ label: node('label'), input: { value: 'A title', required: false } }),
  feedback: () => ({ node: node('status'), busy: vi.fn(), fail: vi.fn() }),
  submit: () => ({ ...node('submit'), disabled: false }),
  button: () => node('button'),
  icon: vi.fn(),
  message: String,
  calendarHref: vi.fn(),
  entryHref: vi.fn(),
}));
vi.mock('@lorenzo/information-editor', () => ({
  renderAudienceControl: vi.fn(),
  renderInformationPayloads: vi.fn(),
  renderBundleEditor: () => ({
    element: node('bundle'),
    ready: async () => {},
    read: () => [],
    destroy: vi.fn(),
  }),
  renderEpistemicSection: (options: unknown) => {
    section(options);
    return { element: node('epistemic'), kind: () => kind.value };
  },
  saveInformationBundle: save,
}));

import { informationForm } from './information';
import type { Information } from './types';

const tags = (form: Node) => form.children.map((c) => (c as Node).tag);
const submitForm = () => submitHandler?.({ preventDefault: () => {} });

describe('note editor kind and certainty', () => {
  beforeEach(() => {
    save.mockReset();
    section.mockReset();
    kind.value = undefined;
  });

  it('places the section right after the text, with kind only', () => {
    const form = informationForm('library', 'entry-1', () => {}) as unknown as Node;
    const order = tags(form);
    expect(order.indexOf('epistemic')).toBe(order.indexOf('bundle') + 1);
    expect(section).toHaveBeenCalledWith(
      expect.not.objectContaining({ knower: expect.anything() }),
    );
  });

  it('starts from the saved kind and sends a changed one', async () => {
    informationForm('library', 'entry-1', () => {}, {
      id: 'info-1',
      type: 'note',
      is_public: false,
      payloads: [],
      epistemic_kind: 'rumour',
    } as unknown as Information);
    expect(section).toHaveBeenCalledWith(expect.objectContaining({ kind: 'rumour' }));
    kind.value = 'prophecy';
    await submitForm();
    expect(save.mock.calls[0][0].draft.epistemicKind).toBe('prophecy');
  });

  it('offers the viewer’s characters, and the note once it is saved', () => {
    const knowers = [{ entityId: 'c-1', name: 'Ada' }];
    informationForm('library', 'entry-1', () => {}, undefined, knowers);
    expect(section).toHaveBeenLastCalledWith(
      expect.objectContaining({ knowers, informationId: undefined }),
    );
    informationForm(
      'library',
      'entry-1',
      () => {},
      { id: 'info-1', payloads: [] } as unknown as Information,
      knowers,
    );
    expect(section).toHaveBeenLastCalledWith(
      expect.objectContaining({ knowers, informationId: 'info-1' }),
    );
  });

  it('passes undefined when the section was left alone', async () => {
    informationForm('library', 'entry-1', () => {});
    await submitForm();
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].draft.epistemicKind).toBeUndefined();
  });
});
