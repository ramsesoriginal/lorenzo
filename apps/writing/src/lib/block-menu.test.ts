import { expect, it } from 'vitest';
import { groupedMenu } from './block-menu';

it('groups a part’s menu under Move, Make, and Readers and versions, with the rest last', () => {
  const run = () => {};
  const menu = groupedMenu([
    { label: 'Copy link', group: 'Readers and versions', run },
    { label: 'Move up', group: 'Move', keys: 'Alt+↑', run },
    { label: 'Remove text', danger: true, run },
    { label: 'Split here', group: 'Make', run },
    { label: 'Move down', group: 'Move', keys: 'Alt+↓', run },
  ]);
  expect(
    menu.map((m) => ('heading' in m ? `# ${m.heading}` : 'label' in m ? m.label : '—')),
  ).toEqual([
    '# Move',
    'Move up',
    'Move down',
    '# Make',
    'Split here',
    '# Readers and versions',
    'Copy link',
    '—',
    'Remove text',
  ]);
  expect(menu[1]).toMatchObject({ keys: 'Alt+↑' });
  expect(menu.at(-1)).toMatchObject({ danger: true });
});
