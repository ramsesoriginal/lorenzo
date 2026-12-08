// A part's menu, grouped (ADR 0536): Move, Make, and Readers and versions, each under its
// heading, in that order, then whatever has no group, such as Remove.
import type { MenuItem } from '@lorenzo/app-shell';
import type { BlockItem } from '@lorenzo/information-editor';

const GROUPS = ['Move', 'Make', 'Readers and versions'] as const;

export function groupedMenu(items: BlockItem[]): MenuItem[] {
  const entry = ({ label, run, keys, danger }: BlockItem): MenuItem => ({
    label,
    run,
    ...(keys && { keys }),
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
