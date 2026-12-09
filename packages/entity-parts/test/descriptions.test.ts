import type { LorenzoClient } from '@lorenzo/api-client';
import { describe, expect, it } from 'vitest';
import { createDescriptions } from '../src/descriptions';

// A text with no entity in it asks the API nothing, so no client is needed to draw it.
const renderer = (externalImages?: boolean) =>
  createDescriptions({
    client: {} as LorenzoClient,
    apiBaseUrl: 'https://api.example',
    loadAppLinks: async () => {},
    entityHref: () => null,
    linkNote: () => null,
    viewerLocales: async () => ['en'],
    ...(externalImages === undefined ? {} : { externalImages }),
  }).descriptionRenderer('tenant');

const PICTURE = '![A gull](https://pictures.example/gull.png)';

describe('descriptionRenderer', () => {
  it('shows a picture from another address by default', async () => {
    const [shown] = await renderer()([PICTURE]);
    expect(shown?.html).toContain('<img');
  });

  it('shows its alt text instead when an app turns external pictures off', async () => {
    const [shown] = await renderer(false)([PICTURE]);
    expect(shown?.html).not.toContain('<img');
    expect(shown?.html).toContain('A gull');
  });
});
