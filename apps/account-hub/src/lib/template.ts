// Finding the parts of a component's markup, and copies of its <template>s (packages/app-shell), and
// what only the hub does with a template that is exactly one row, card or box.
import { fromTemplate } from '@lorenzo/app-shell';

export { fromTemplate, requiredIn } from '@lorenzo/app-shell';

// The one element a <template> holds, for a template that is exactly one row, card or box. It is
// taken by being the first element, not by its tag, so its markup can be an <li> today and an
// <article> tomorrow without anything breaking.
export function rootElement(fragment: ParentNode): HTMLElement {
  const root = fragment.firstElementChild;

  if (!(root instanceof HTMLElement)) {
    throw new Error('A template holds no element.');
  }

  return root;
}

// A fresh copy of the one element a <template> holds: a row, a card, a component.
export function cloneRoot(container: ParentNode, selector: string): HTMLElement {
  return rootElement(fromTemplate(container, selector));
}
