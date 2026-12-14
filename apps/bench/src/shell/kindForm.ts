// The kinds that need data of their own (ADR 0559, ADR 0560, ADR 0563): the ones an entry has, to
// take away, a choice of the others, and the small form for the one being given. What is chosen
// is kept in the bench (`kindForms`), so the page can be drawn again under it.

import type { Bench } from '../core/bench';
import { DATA_KINDS, type DataKind, type KindData, WEB_LAYOUTS } from '../core/transport';
import { icon, kindIcon } from './icons';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

export const DATA_KIND_LABELS: Record<DataKind, string> = {
  calendar: 'Calendar',
  calendar_period: 'Calendar period',
  observance: 'Observance',
  edition: 'Edition',
  scene_telling: 'Scene telling',
  scene_appearance: 'Scene appearance',
  map: 'Map',
  connection: 'Connection',
  relationship: 'Relationship',
  social_web: 'Social web',
};

/** The chips of the data kinds the entry has, each taken away by unticking it. */
export function dataKindChips(bench: Bench, id: string, kinds: readonly string[]): HTMLElement[] {
  return DATA_KINDS.filter((k) => kinds.includes(k)).map((kind) => {
    const label = el('label', 'chip kind-choice');
    label.title = `Take ${DATA_KIND_LABELS[kind]} away (its data goes with it)`;
    const input = el('input', 'sr-only');
    input.type = 'checkbox';
    input.checked = true;
    input.dataset.key = `kind:${id}:${kind}`;
    input.addEventListener('change', () => {
      if (!input.checked) void bench.setDataKind(id, kind, null);
    });
    label.append(input, icon(kindIcon([kind]), 14), el('span', undefined, DATA_KIND_LABELS[kind]));
    return label;
  });
}

/** A choice of the data kinds the entry does not have, which opens the form for one. */
export function dataKindPicker(bench: Bench, id: string, kinds: readonly string[]): HTMLElement {
  const select = el('select', 'kind-more');
  select.setAttribute('aria-label', 'Give a kind that needs data');
  select.dataset.key = `kind-more:${id}`;
  select.append(new Option('More kinds…', ''));
  for (const kind of DATA_KINDS)
    if (!kinds.includes(kind)) select.append(new Option(DATA_KIND_LABELS[kind], kind));
  select.addEventListener('change', () => {
    if (select.value) bench.askKind(id, select.value as DataKind);
  });
  return select;
}

/** A labelled field in the form. */
function field(text: string, control: HTMLElement): HTMLElement {
  const label = el('label', 'kind-field');
  label.append(el('span', 'muted', text), control);
  return label;
}

/**
 * A choice of an entry: a search over the entries the person can see, and the matches. `kinds`
 * keeps it to entries of those kinds (the Book of an Edition); none means any entry.
 */
function entryChoice(
  bench: Bench,
  label: string,
  key: string,
  value: string | undefined,
  kinds: readonly string[] | null,
  set: (id: string | undefined) => void,
  optional = false,
): HTMLElement {
  const box = el('span', 'kind-entry');
  const search = el('input');
  search.type = 'search';
  search.placeholder = 'Search';
  search.setAttribute('aria-label', `Search for ${label.toLowerCase()}`);
  search.dataset.key = `${key}:q`;
  const select = el('select');
  select.dataset.key = key;
  select.setAttribute('aria-label', label);
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const found = bench
      .listing()
      .filter((e) => !kinds || e.kinds.some((k) => kinds.includes(k)))
      .filter((e) => e.id === value || !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
      .slice(0, 100);
    select.replaceChildren(new Option(optional ? 'None' : 'Choose…', ''));
    for (const e of found) select.append(new Option(e.name, e.id, false, e.id === value));
  };
  fill();
  search.addEventListener('input', fill);
  select.addEventListener('change', () => set(select.value || undefined));
  box.append(search, select);
  return box;
}

const numberInput = (
  key: string,
  value: number | undefined,
  set: (n: number | undefined) => void,
) => {
  const input = el('input');
  input.type = 'number';
  input.step = '1';
  input.dataset.key = key;
  input.value = value === undefined ? '' : String(value);
  input.addEventListener('input', () => {
    const n = input.value.trim() === '' ? undefined : Number(input.value);
    set(n !== undefined && Number.isInteger(n) ? n : undefined);
  });
  return input;
};

const textInput = (
  key: string,
  value: string | undefined,
  set: (t: string | undefined) => void,
) => {
  const input = el('input');
  input.dataset.key = key;
  input.value = value ?? '';
  input.addEventListener('input', () => set(input.value.trim() || undefined));
  return input;
};

const SHEETS: [string, string][] = [
  ['plane', 'A plane, with its own units'],
  ['outline', 'An outline, with no measure'],
  ['sphere', 'A sphere, in longitude and latitude'],
];

/** The sheet of a Map (`lorenzo.map-system/1`): grids are set in Maps. */
export function mapSystem(sheet: string, width: number, height: number): Record<string, unknown> {
  if (sheet === 'sphere')
    return { format: 'lorenzo.map-system/1', kind: 'sphere', extent: [-180, -90, 180, 90] };
  return { format: 'lorenzo.map-system/1', kind: sheet, extent: [0, 0, width, height] };
}

/** The smallest calendar there is, as a start to write over. */
export const CALENDAR_START = {
  format: 'lorenzo.calendar/1',
  segments: [{ key: 'first', name: 'First month', days: 30, kind: 'month', in_week: true }],
  moons: [],
};

/** The form for the kind being given, or null when none is open on the entry. */
export function dataKindForm(bench: Bench, id: string, name: string): HTMLElement | null {
  const form = bench.kindForms.get(id);
  if (!form) return null;
  const { kind } = form;
  const data: KindData = form.data;
  const key = (f: string) => `kind-form:${id}:${f}`;
  const box = el('form', 'kind-form');
  box.setAttribute('aria-label', `Make ${name} a ${DATA_KIND_LABELS[kind]}`);
  box.append(el('p', 'kind-what', `Make ${name} a ${DATA_KIND_LABELS[kind].toLowerCase()}:`));
  const fields = el('div', 'kind-fields');
  const problem = el('p', 'bad kind-refused');
  problem.setAttribute('role', 'alert');
  problem.hidden = !form.refused;
  problem.textContent = form.refused ?? '';
  // What is read at the last moment, as the definition typed: null when it does not read.
  let finish: () => boolean = () => true;

  const calendarChoice = () =>
    field(
      'Calendar',
      entryChoice(bench, 'Calendar', key('calendar'), data.calendar_id, ['calendar'], (v) => {
        data.calendar_id = v;
      }),
    );

  switch (kind) {
    case 'map': {
      const sheet = el('select');
      sheet.dataset.key = key('sheet');
      for (const [v, t] of SHEETS) sheet.append(new Option(t, v));
      const extent = (data.system?.extent as number[] | undefined) ?? [0, 0, 1000, 800];
      sheet.value = String(data.system?.kind ?? 'plane');
      const w = numberInput(key('width'), (extent[2] ?? 0) - (extent[0] ?? 0), () => sync());
      const h = numberInput(key('height'), (extent[3] ?? 0) - (extent[1] ?? 0), () => sync());
      const sync = () => {
        data.system = mapSystem(sheet.value, Number(w.value) || 1000, Number(h.value) || 800);
        for (const input of [w, h])
          if (input.parentElement) input.parentElement.hidden = sheet.value === 'sphere';
      };
      sheet.addEventListener('change', sync);
      fields.append(field('Sheet', sheet), field('Width', w), field('Height', h));
      sync();
      fields.append(el('p', 'muted', 'A grid of squares or hexes is set in Maps.'));
      break;
    }
    case 'connection':
    case 'relationship': {
      fields.append(
        field(
          'One end',
          entryChoice(bench, 'One end', key('end_a'), data.end_a, null, (v) => {
            data.end_a = v;
          }),
        ),
        field(
          'The other end',
          entryChoice(bench, 'The other end', key('end_b'), data.end_b, null, (v) => {
            data.end_b = v;
          }),
        ),
      );
      const one = el('input');
      one.type = 'checkbox';
      one.dataset.key = key('one_way');
      one.checked = data.one_way === true;
      one.addEventListener('change', () => {
        data.one_way = one.checked || undefined;
      });
      const label = el('label', 'kind-field');
      label.append(one, el('span', undefined, 'One way, from the one end to the other'));
      fields.append(label);
      if (kind === 'relationship')
        fields.append(el('p', 'muted', 'An end of a relationship is never a relationship.'));
      break;
    }
    case 'calendar': {
      const area = el('textarea', 'mono kind-json');
      area.dataset.key = key('definition');
      area.rows = 8;
      area.value = JSON.stringify(data.definition ?? CALENDAR_START, null, 2);
      fields.append(field('Definition (lorenzo.calendar/1, as JSON)', area));
      finish = () => {
        try {
          data.definition = JSON.parse(area.value) as Record<string, unknown>;
          return true;
        } catch {
          problem.hidden = false;
          problem.textContent = 'The definition is not JSON.';
          return false;
        }
      };
      break;
    }
    case 'calendar_period':
      fields.append(
        calendarChoice(),
        field(
          'Year',
          numberInput(key('year'), data.year, (n) => {
            data.year = n;
          }),
        ),
        field(
          'Segment (for a month or a day)',
          textInput(key('segment'), data.segment, (t) => {
            data.segment = t;
          }),
        ),
        field(
          'Day (for a day)',
          numberInput(key('day'), data.day, (n) => {
            data.day = n;
          }),
        ),
        field(
          'Parent period',
          entryChoice(
            bench,
            'Parent period',
            key('parent'),
            data.parent_period_id,
            ['calendar_period'],
            (v) => {
              data.parent_period_id = v;
            },
            true,
          ),
        ),
      );
      break;
    case 'observance': {
      const rule = data.rule ?? { segment: '', day: 1, when: { every: 1, offset: 0 } };
      const keep = () => {
        data.rule = rule.segment ? rule : undefined;
      };
      fields.append(
        calendarChoice(),
        field(
          'Segment',
          textInput(key('segment'), rule.segment || undefined, (t) => {
            rule.segment = t ?? '';
            keep();
          }),
        ),
        field(
          'Day',
          numberInput(key('day'), rule.day, (n) => {
            rule.day = n ?? 1;
            keep();
          }),
        ),
        field(
          'Every how many years',
          numberInput(key('every'), rule.when.every, (n) => {
            rule.when.every = n ?? 1;
            keep();
          }),
        ),
        field(
          'Offset',
          numberInput(key('offset'), rule.when.offset, (n) => {
            rule.when.offset = n ?? 0;
            keep();
          }),
        ),
      );
      break;
    }
    case 'edition':
      fields.append(
        field(
          'Book',
          entryChoice(bench, 'Book', key('book'), data.book_id, ['book'], (v) => {
            data.book_id = v;
          }),
        ),
      );
      break;
    case 'scene_telling':
    case 'scene_appearance':
      fields.append(
        field(
          'Scene',
          entryChoice(bench, 'Scene', key('scene'), data.scene_id, ['scene'], (v) => {
            data.scene_id = v;
          }),
        ),
      );
      break;
    case 'social_web': {
      const layout = el('select');
      layout.dataset.key = key('layout');
      for (const l of WEB_LAYOUTS) layout.append(new Option(l, l));
      data.layout ??= 'stress';
      layout.value = data.layout;
      layout.addEventListener('change', () => {
        data.layout = layout.value as KindData['layout'];
      });
      fields.append(field('Layout', layout));
      break;
    }
  }

  const actions = el('div', 'delete-actions');
  const give = el(
    'button',
    'btn',
    form.busy ? 'Giving…' : `Make it a ${DATA_KIND_LABELS[kind].toLowerCase()}`,
  );
  give.type = 'submit';
  give.disabled = !!form.busy;
  const cancel = el('button', 'btn quiet', 'Cancel');
  cancel.type = 'button';
  cancel.addEventListener('click', () => bench.closeKindForm(id));
  actions.append(give, cancel);
  box.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (finish()) void bench.setDataKind(id, kind, data);
  });
  box.append(fields, problem, actions);
  return box;
}
