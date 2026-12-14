// Contents and numbering, a place of a work's page (ADR 0536, RFC 0058's prototype): how the work
// is numbered and listed in Read, print and export, the part's own settings, its Editions, and
// the updates of a copy. Each section says what it does beside its fields, as the brand's forms do,
// and each change is saved as it is made: the outline beside it shows the new numbers at once.
// The outline itself is changed in the rail and on the page, not here.
import { client, unwrap } from './api';
import { compositionReview } from './composition-review';
import { contentsOf } from './contents';
import { askIssueDate, issueDates, setIssueDates, setIssueNumber, takeArrival } from './issue';
import { issueLabel } from './issue-words';
import { numberingOf } from './numbering';
import {
  example,
  levelName,
  type Row,
  rowsOf,
  type Settings,
  STYLES,
  settingsOf,
} from './numbering-rows';

type Outline = {
  id: string;
  name: string;
  kind: string;
  editions: { id: string; name: string }[];
  issue_number?: number | null;
  issue_date?: { entity_id: string; name: string } | null;
};

export type SettingsHooks = {
  /** A setting was saved: the rail shows it now. */
  saved(): Promise<void>;
  /** Open a part's page, or an Edition's. */
  open(id: string): void;
  /** Open the settings of the work's top, from a part's. */
  top(): void;
  /** A change made, with the way to take it back. */
  done(title: string, undo: () => Promise<void>): void;
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = '') => {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
};

/** A section of the place: what it is and does on one side, its fields on the other. */
function section(key: string, title: string, about: string) {
  const box = el('section', '', 'form-section');
  box.dataset.section = key;
  const id = `settings-${key}`;
  box.setAttribute('aria-labelledby', id);
  const text = el('div', '', 'form-section-text');
  const heading = el('h2', title);
  heading.id = id;
  text.append(heading, el('p', about));
  const fields = el('div', '', 'form-section-fields settings-fields');
  box.append(text, fields);
  return { box, fields };
}

const field = (label: string, input: HTMLElement) => {
  const wrapper = el('label', '', 'settings-field');
  wrapper.append(el('span', label), input);
  return wrapper;
};

const check = (label: string, value: boolean, change: (value: boolean) => void) => {
  const wrapper = el('label', '', 'settings-check');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = value;
  input.addEventListener('change', () => change(input.checked));
  wrapper.append(input, ` ${label}`);
  return wrapper;
};

const numberInput = (value: number | null | undefined, min = 1) => {
  const input = el('input', '', 'text-input');
  input.type = 'number';
  input.min = String(min);
  input.max = '999999';
  input.inputMode = 'numeric';
  input.value = value == null ? '' : String(value);
  return input;
};

/**
 * Saves made one after another, each naming the version the last one left, and a status line that
 * says when they are done.
 */
function saver(status: HTMLElement, version: string, hooks: SettingsHooks) {
  let current = version;
  let queue: Promise<void> = Promise.resolve();
  return (write: (version: string) => Promise<string>) => {
    status.textContent = 'Saving…';
    queue = queue.then(async () => {
      try {
        current = await write(current);
        status.textContent = 'Saved';
        await hooks.saved();
      } catch (error) {
        status.textContent = error instanceof Error ? error.message : 'This could not be saved.';
      }
    });
    return queue;
  };
}

/** Draw the place for the part `id` of a work into `host`. */
export async function settingsPlace(
  host: HTMLElement,
  tenant: string,
  part: Outline,
  work: Outline,
  hooks: SettingsHooks,
) {
  const id = part.id;
  const [numbering, contents] = await Promise.all([
    numberingOf(tenant, id),
    contentsOf(tenant, id),
  ]);
  const top = numbering.root_id === id;
  const title = el('h1', 'Contents and numbering', 'place-title');
  title.dataset.pageTitle = '';
  title.tabIndex = -1;
  const sub = el(
    'p',
    top
      ? `How “${part.name}” is numbered and listed in Read, print and export. Titles are never changed.`
      : `How “${part.name}” is numbered and listed in “${work.name}”. Titles are never changed.`,
    'place-sub',
  );
  const status = el('p', '', 'caption settings-status');
  status.setAttribute('role', 'status');
  const form = el('div', '', 'settings-form');
  host.replaceChildren(title, sub, status, form);

  const saveNumbering = saver(status, numbering.version, hooks);
  const putNumbering = (settings: typeof numbering.settings) =>
    saveNumbering(
      async (version) =>
        (
          await unwrap(
            await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/numbering', {
              params: { path: { tenant_id: tenant, id }, header: { 'if-match': version } },
              body: settings,
            }),
          )
        ).version,
    );
  const saveContents = saver(status, contents.version, hooks);
  const putContents = (settings: typeof contents.settings) =>
    saveContents(
      async (version) =>
        (
          await unwrap(
            await client.PUT('/tenants/{tenant_id}/writing/entries/{id}/contents', {
              params: { path: { tenant_id: tenant, id }, header: { 'if-match': version } },
              body: settings,
            }),
          )
        ).version,
    );
  const numberingNow = structuredClone(numbering.settings);
  const contentsNow = structuredClone(contents.settings);

  if (top) {
    // Numbering: one row a level, its style and where it starts (the prototype's table).
    const { box, fields } = section(
      'numbering',
      'Numbering',
      'Each level and its style. “No number” at a level stops the numbering there. Numbers start again inside each part above.',
    );
    const table = el('div', '', 'settings-levels');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', 'Numbering');
    const shown = el('p', '', 'caption settings-example');
    shown.setAttribute('aria-live', 'polite');
    let rows: Row[] = rowsOf(numberingNow as Settings);
    const commit = () => {
      Object.assign(numberingNow, settingsOf(rows, numberingNow as Settings));
      shown.textContent = example(numberingNow as Settings);
      void putNumbering(numberingNow);
    };
    const draw = () => {
      table.replaceChildren();
      rows.forEach((row, i) => {
        const line = el('div', '', 'settings-level');
        line.setAttribute('role', 'row');
        const name = el('span', levelName(i), 'settings-level-name');
        name.setAttribute('role', 'rowheader');
        const style = el('select', '', 'text-input');
        for (const [value, label] of STYLES) {
          const option = el('option', label);
          option.value = value;
          style.append(option);
        }
        style.value = row.style;
        style.setAttribute('aria-label', `Style: ${levelName(i)}`);
        style.addEventListener('change', () => {
          row.style = style.value as Row['style'];
          commit();
          // The rows again: a level turned on offers the next one. The focus stays where it is.
          rows = rowsOf(numberingNow as Settings);
          draw();
          table.querySelectorAll('select')[i]?.focus();
        });
        const start = numberInput(row.start);
        start.setAttribute('aria-label', `Starts at: ${levelName(i)}`);
        start.addEventListener('change', () => {
          row.start = Number(start.value) || 1;
          commit();
        });
        // A level without a number has nothing to start at, nor a number above to show.
        start.disabled = row.style === 'none';
        const cells: HTMLElement[] = [field('Style', style), field('Starts at', start)];
        if (i > 0) {
          const parents = check('With the number above', row.include_parents, (value) => {
            row.include_parents = value;
            commit();
          });
          const box = parents.querySelector('input');
          box?.setAttribute('aria-label', `With the number above: ${levelName(i)}`);
          if (box) box.disabled = row.style === 'none';
          cells.push(parents);
        }
        // A label cannot be a cell: each sits in one.
        const wrapped = cells.map((cell) => {
          const box = el('div');
          box.setAttribute('role', 'cell');
          box.append(cell);
          return box;
        });
        line.append(name, ...wrapped);
        table.append(line);
      });
    };
    draw();
    shown.textContent = example(numberingNow as Settings);
    fields.append(table, shown);
    form.append(box);

    // Contents: the list made from the outline, at the start.
    const listed = section(
      'contents',
      'Contents',
      'A list made from the outline, at the start of Read, print and export.',
    );
    const depth = numberInput(contentsNow.depth);
    depth.max = '100';
    depth.addEventListener('change', () => {
      contentsNow.depth = Math.max(1, Number(depth.value) || 1);
      void putContents(contentsNow);
    });
    const template = el('input', '', 'text-input');
    template.type = 'text';
    template.maxLength = 120;
    template.value = contentsNow.template;
    template.addEventListener('change', () => {
      contentsNow.template = template.value;
      void putContents(contentsNow);
    });
    listed.fields.append(
      check('Show a contents list at the start', contentsNow.enabled, (value) => {
        contentsNow.enabled = value;
        void putContents(contentsNow);
      }),
      field('Levels it lists', depth),
      field('Each line', template),
      el(
        'p',
        'Use {title} once, with {number} if you want it. Other words show as written.',
        'caption',
      ),
    );
    form.append(listed.box);
  }

  if (part.kind === 'chapter') {
    // This chapter: its own number, and how the contents list it.
    const own = section(
      'chapter',
      'This chapter',
      top
        ? 'How this chapter is numbered and listed.'
        : `How this chapter is numbered and listed. The levels are set for all of “${work.name}”.`,
    );
    const override = numberInput(numberingNow.override);
    override.addEventListener('change', () => {
      numberingNow.override = override.value ? Number(override.value) : null;
      void putNumbering(numberingNow);
    });
    const role = el('select', '', 'text-input');
    for (const [value, label] of [
      ['chapter', 'A chapter'],
      ['contents', 'The contents'],
      ['index', 'An index'],
      ['glossary', 'A glossary'],
    ] as const) {
      const option = el('option', label);
      option.value = value;
      role.append(option);
    }
    role.value = contentsNow.role;
    role.addEventListener('change', () => {
      contentsNow.role = role.value as typeof contentsNow.role;
      void putContents(contentsNow);
    });
    own.fields.append(
      check('Leave this chapter unnumbered', numberingNow.unnumbered, (value) => {
        numberingNow.unnumbered = value;
        void putNumbering(numberingNow);
      }),
      field('Use this number', override),
      check('Start counting again here', numberingNow.restart, (value) => {
        numberingNow.restart = value;
        void putNumbering(numberingNow);
      }),
      check('Stop counting after this chapter', numberingNow.end, (value) => {
        numberingNow.end = value;
        void putNumbering(numberingNow);
      }),
      field('What it is', role),
      el(
        'p',
        'The contents fills itself from the outline, before your text. An index and a glossary keep the text you write.',
        'caption',
      ),
      check('List it in the contents', contentsNow.included, (value) => {
        contentsNow.included = value;
        void putContents(contentsNow);
      }),
    );
    if (!top) {
      const all = el('button', `Numbering and contents of “${work.name}”`, 'btn btn-secondary');
      all.type = 'button';
      all.addEventListener('click', () => hooks.top());
      own.fields.append(all);
    }
    form.append(own.box);
  }

  if (top && part.kind === 'edition') {
    // This issue: its own number and in-world date, for the dateline (ADR 0545).
    const issue = section(
      'issue',
      'This issue',
      'Its number and its date in the world. The Newspaper look prints them under the masthead. Changing them changes only this issue.',
    );
    let number = part.issue_number ?? null;
    const numberField = numberInput(number);
    const writeNumber = async (next: number | null) => {
      number = await setIssueNumber(tenant, id, next);
      numberField.value = number == null ? '' : String(number);
      await hooks.saved();
    };
    numberField.addEventListener('change', () => {
      const before = number;
      const next = numberField.value ? Math.max(1, Math.round(Number(numberField.value))) : null;
      if (next === before) return;
      status.textContent = 'Saving…';
      void writeNumber(next).then(
        () => {
          status.textContent = 'Saved';
          hooks.done(next ? `Number: ${issueLabel(next)}` : 'Number cleared', () =>
            writeNumber(before),
          );
        },
        (error: unknown) => {
          status.textContent = error instanceof Error ? error.message : 'This could not be saved.';
          numberField.value = before == null ? '' : String(before);
        },
      );
    });
    let date = part.issue_date ?? null;
    const dateText = el('span', '', 'settings-value');
    const dateButton = el('button', '', 'btn btn-secondary');
    dateButton.type = 'button';
    dateButton.id = 'issue-date';
    const showDate = () => {
      dateText.textContent = date?.name ?? 'Not set';
      dateButton.textContent = date ? 'Change' : 'Set the date';
      dateButton.setAttribute('aria-label', date ? 'Change the date' : 'Set the date');
    };
    showDate();
    const writeDates = async (periods: string[]) => {
      await setIssueDates(tenant, id, periods);
      const read = await unwrap(
        await client.GET('/tenants/{tenant_id}/writing/entries/{id}', {
          params: { path: { tenant_id: tenant, id } },
        }),
      );
      date = read.issue_date ?? null;
      showDate();
      await hooks.saved();
    };
    dateButton.addEventListener('click', () => {
      void (async () => {
        const before = await issueDates(tenant, id);
        const chosen = await askIssueDate(tenant, before);
        dateButton.focus();
        if (!chosen || chosen.join() === before.join()) return;
        status.textContent = 'Saving…';
        try {
          await writeDates(chosen);
          status.textContent = 'Saved';
          hooks.done(date ? `Date: ${date.name}` : 'Date cleared', () => writeDates(before));
        } catch (error) {
          status.textContent = error instanceof Error ? error.message : 'This could not be saved.';
        }
      })();
    });
    const dateRow = el('div', '', 'settings-field');
    const dateLabel = el('span', 'In-world date');
    dateLabel.id = 'issue-date-label';
    dateText.id = 'issue-date-value';
    dateButton.setAttribute('aria-describedby', 'issue-date-label issue-date-value');
    const dateLine = el('span', '', 'settings-date');
    dateLine.append(dateText, dateButton);
    dateRow.append(dateLabel, dateLine);
    // Just made from the issue before: what it shares and copies, said once, beside the date it
    // asks for (ADR 0545).
    const arrival = takeArrival(id);
    const note = el('p', arrival ?? '', 'settings-arrival');
    note.setAttribute('role', 'status');
    note.hidden = !arrival;
    issue.fields.append(note, field('Number', numberField), dateRow);
    form.append(issue.box);
  }

  if (top && part.kind === 'edition') {
    // Editions: independent copies, each with its own words and outline.
    const editions = section(
      'editions',
      'Editions',
      'Another edition is an independent copy, with its own words and outline. It starts private.',
    );
    const list = el('ul', '', 'settings-editions');
    for (const edition of work.editions) {
      const item = el('li');
      if (edition.id === id) item.append(el('span', `${edition.name} (this one)`));
      else {
        const go = el('button', edition.name, 'btn btn-text');
        go.type = 'button';
        go.addEventListener('click', () => hooks.open(edition.id));
        item.append(go);
      }
      list.append(item);
    }
    const name = el('input', '', 'text-input');
    name.maxLength = 300;
    name.placeholder = `${part.name}, second edition`;
    const make = el('button', 'Make another edition', 'btn btn-secondary');
    make.type = 'button';
    const copy = crypto.randomUUID();
    make.addEventListener('click', () => {
      make.disabled = true;
      status.textContent = 'Making the edition…';
      void (async () => {
        try {
          const made = await unwrap(
            await client.POST('/tenants/{tenant_id}/writing/editions', {
              params: { path: { tenant_id: tenant } },
              body: { id: copy, name: name.value.trim() || 'New edition', source_edition_id: id },
            }),
          );
          status.textContent = `Made “${made.name}”`;
          hooks.open(made.id);
        } catch (error) {
          status.textContent =
            error instanceof Error ? error.message : 'The edition could not be made.';
          make.disabled = false;
        }
      })();
    });
    editions.fields.append(list, field('Name of the new edition', name), make);
    form.append(editions.box);
  }

  if (top) {
    // Updates: what changed where this work was copied from, to take or leave.
    const updates = section(
      'updates',
      'Updates',
      'If this work was copied from a repository, the changes made there since, to review.',
    );
    updates.fields.append(compositionReview(tenant, id));
    form.append(updates.box);
  }
}
