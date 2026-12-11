// A part's menu, grouped (ADR 0536): Move, Make, and Readers and versions, each under its
// heading, in that order, then whatever has no group, such as Remove.
import type { MenuItem } from '@lorenzo/app-shell';
import type { BlockItem } from '@lorenzo/information-editor';

const GROUPS = ['Move', 'Make', 'Readers and versions'] as const;

/** Each entry's icon, as the prototype's block menu has them, by the start of its label. */
const ICONS: [string, string][] = [
  ['Move up', 'up'],
  ['Move down', 'down'],
  ['Move to another', 'move'],
  ['Split', 'split'],
  ['Make a Chapter', 'kind-chapter-add'],
  ['Make a Scene', 'kind-scene'],
  ['Use a Scene', 'kind-scene'],
  ['Style', 'quote'],
  ['Select', 'select-item'],
  ['Unselect', 'select-item'],
  ['Copy link', 'link'],
  ['Who can see', 'private'],
  ['Remove', 'delete'],
];
const iconOf = (label: string) => ICONS.find(([start]) => label.startsWith(start))?.[1];

export function groupedMenu(items: BlockItem[]): MenuItem[] {
  const entry = ({ label, run, keys, danger }: BlockItem): MenuItem => ({
    label,
    run,
    ...(iconOf(label) && { icon: iconOf(label) }),
    // Keys as the other menus spell them: "Alt ↑", not "Alt+↑".
    ...(keys && { keys: keys.replaceAll('+', ' ') }),
    ...(danger && { danger }),
  });
  const out: MenuItem[] = [];
  for (const group of GROUPS) {
    const inside = items.filter((item) => item.group === group);
    if (inside.length) out.push({ heading: group }, ...inside.map(entry));
  }
  const rest = items.filter((item) => !item.group);
  if (rest.length) out.push({ separator: true }, ...rest.map(entry));
  return out;
}
