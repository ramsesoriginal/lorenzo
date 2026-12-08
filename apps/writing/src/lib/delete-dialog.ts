// Deleting a work asks what becomes of what is in it (ADR 0415's confirmation, with a choice): its
// chapters and scenes are kept on Home, each on its own, unless the writer chooses to delete them
// too. Keeping them is the default, since nothing kept is lost.
import { closeDialog, fadeOnDismiss, openDialog } from '@lorenzo/app-shell';

export type DeleteChoice = { withParts: boolean };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

/**
 * Ask whether to delete the work named `name`, what it is (`kind`, "book"), and with it the `parts`
 * chapters and scenes inside it or not. Resolves the choice, or null when cancelled.
 */
export function askDelete(options: {
  name: string;
  kind: string;
  /** What is deleted whatever is chosen, in a sentence. */
  takes: string;
  parts: number;
}): Promise<DeleteChoice | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog');
    const form = el('form', '', 'stack-tight');
    const heading = el('h2', `Delete “${options.name}”?`);
    heading.id = `delete-${crypto.randomUUID()}`;
    dialog.setAttribute('aria-labelledby', heading.id);
    form.append(heading, el('p', `${options.takes} This cannot be undone.`));

    const parts = options.parts === 1 ? 'the chapter' : `the ${options.parts} chapters and scenes`;
    let withParts = false;
    const confirm = el('button', '', 'btn btn-danger');
    confirm.type = 'submit';
    const label = () => {
      confirm.textContent = withParts
        ? `Delete the ${options.kind} and ${parts}`
        : `Delete the ${options.kind}`;
    };
    label();

    if (options.parts) {
      const choice = el('fieldset', '', 'stack-tight delete-choice');
      choice.append(
        el(
          'legend',
          options.parts === 1
            ? 'The chapter in it'
            : `The ${options.parts} chapters and scenes in it`,
        ),
      );
      const option = (text: string, value: boolean) => {
        const row = el('label', '', 'settings-check');
        const input = el('input');
        input.type = 'radio';
        input.name = 'parts';
        input.checked = value === withParts;
        input.addEventListener('change', () => {
          withParts = value;
          label();
        });
        row.append(input, ` ${text}`);
        return row;
      };
      choice.append(
        option(
          options.parts === 1
            ? 'Keep it on Home, to place in another book or delete later'
            : 'Keep them on Home, each on its own, to place in another book or delete later',
          false,
        ),
        option(options.parts === 1 ? 'Delete it too' : 'Delete them too', true),
      );
      form.append(choice);
    }

    const row = el('div', '', 'row');
    const cancel = el('button', 'Cancel', 'btn btn-secondary');
    cancel.type = 'button';
    row.append(cancel, confirm);
    form.append(row);
    dialog.append(form);
    document.body.append(dialog);
    fadeOnDismiss(dialog);

    let answer: DeleteChoice | null = null;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      answer = { withParts };
      closeDialog(dialog);
    });
    cancel.addEventListener('click', () => closeDialog(dialog));
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(answer);
    });
    openDialog(dialog);
    // Cancel first, as the shell's confirmations do: Enter never deletes by accident.
    cancel.focus();
  });
}
