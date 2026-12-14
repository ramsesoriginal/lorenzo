import { describe, expect, it } from 'vitest';
import {
  canDuplicate,
  DATA_KINDS,
  decimalText,
  EDITABLE_KINDS,
  KIND_FIELDS,
  KIND_ORDER,
  kindBody,
  kindDataProblem,
  kindRefused,
  parseDecimal,
} from './transport';

describe('kinds an author gives here (RFC 0059)', () => {
  it('lets any entry take any free kind beside its others, a fact too', () => {
    for (const kind of EDITABLE_KINDS) expect(kindRefused(['fact', 'being'], kind)).toBeNull();
    expect(canDuplicate(['item', 'fact', 'scene'])).toBe(true);
    expect(EDITABLE_KINDS).toEqual(expect.arrayContaining(['location', 'feature']));
    expect(kindRefused(['item'], 'location')).toBeNull();
    expect(canDuplicate(['location', 'feature'])).toBe(true);
  });

  it('keeps an inventory item out of the catalog', () => {
    expect(kindRefused(['item_instance'], 'item')).toMatch(/inventory item/);
    expect(kindRefused(['item_instance'], 'fact')).toBeNull();
  });

  it('lists the kinds in the order the API sends them', () => {
    expect(
      [...EDITABLE_KINDS].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b)),
    ).toEqual(EDITABLE_KINDS);
  });
});

describe('decimals', () => {
  it('writes a number as the API reads a float', () => {
    expect(decimalText(3)).toBe('3.0');
    expect(decimalText(1.5)).toBe('1.5');
    expect(decimalText(-2)).toBe('-2.0');
  });

  it('reads what is typed, with a point or a comma', () => {
    expect(parseDecimal('1.5')).toBe(1.5);
    expect(parseDecimal(' 2,25 ')).toBe(2.25);
    expect(parseDecimal('-3')).toBe(-3);
  });

  it('refuses what is not a plain decimal', () => {
    for (const t of ['', 'abc', '1e3', '1.', '.5', '1.2.3', '--1'])
      expect(parseDecimal(t)).toBeNull();
  });
});

describe('kinds that need data (ADR 0559, ADR 0560, ADR 0563)', () => {
  const system = { format: 'lorenzo.map-system/1', kind: 'plane', extent: [0, 0, 10, 10] };
  const rule = { segment: 'first', day: 1, when: { every: 1, offset: 0 } };

  it('sends only the kind’s own fields, the ones that are set', () => {
    expect(kindBody('map', { system })).toEqual({ system });
    expect(kindBody('connection', { end_a: 'a', end_b: 'b', one_way: true, book_id: 'x' })).toEqual(
      { end_a: 'a', end_b: 'b', one_way: true },
    );
    expect(kindBody('relationship', { end_a: 'a', end_b: 'b' })).toEqual({
      end_a: 'a',
      end_b: 'b',
    });
    expect(kindBody('calendar', { definition: { format: 'lorenzo.calendar/1' } })).toEqual({
      definition: { format: 'lorenzo.calendar/1' },
    });
    expect(
      kindBody('calendar_period', {
        calendar_id: 'k',
        year: 0,
        segment: '',
        parent_period_id: undefined,
      }),
    ).toEqual({ calendar_id: 'k', year: 0 });
    expect(kindBody('observance', { calendar_id: 'k', rule })).toEqual({ calendar_id: 'k', rule });
    expect(kindBody('edition', { book_id: 'b' })).toEqual({ book_id: 'b' });
    expect(kindBody('scene_telling', { scene_id: 's' })).toEqual({ scene_id: 's' });
    expect(kindBody('scene_appearance', { scene_id: 's' })).toEqual({ scene_id: 's' });
    expect(kindBody('social_web', { layout: 'stress' })).toEqual({ layout: 'stress' });
  });

  it('knows every data kind, and none of them is a free one or a play kind', () => {
    for (const kind of DATA_KINDS) {
      expect(KIND_FIELDS[kind].required.length).toBeGreaterThan(0);
      expect(EDITABLE_KINDS as readonly string[]).not.toContain(kind);
    }
    for (const play of ['session', 'item_instance', 'character', 'feature_instance'])
      expect(DATA_KINDS as readonly string[]).not.toContain(play);
    expect([...DATA_KINDS].sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b))).toEqual(
      DATA_KINDS,
    );
  });

  it('refuses stray data, and a kind without what it rests on', () => {
    expect(kindDataProblem('e', 'edition', { book_id: 'b', scene_id: 's' })).toMatch(
      /scene_id do not belong to edition/,
    );
    expect(kindDataProblem('e', 'connection', { end_a: 'a' })).toMatch(/the other end/);
    expect(kindDataProblem('e', 'social_web', {})).toMatch(/the layout/);
    expect(kindDataProblem('e', 'calendar_period', { calendar_id: 'k' })).toMatch(/the year/);
    expect(kindDataProblem('e', 'calendar_period', { calendar_id: 'k', year: 1, day: 3 })).toMatch(
      /segment/,
    );
    expect(kindDataProblem('e', 'map', { system })).toBeNull();
  });

  it('keeps a relationship from being an end of one, but lets a connection name itself', () => {
    const kindsOf = (id: string) => (id === 'tie' ? ['relationship'] : ['being']);
    expect(kindDataProblem('e', 'relationship', { end_a: 'e', end_b: 'b' }, kindsOf)).toMatch(
      /own ends/,
    );
    expect(kindDataProblem('e', 'relationship', { end_a: 'a', end_b: 'tie' }, kindsOf)).toMatch(
      /never a relationship/,
    );
    expect(kindDataProblem('e', 'relationship', { end_a: 'a', end_b: 'b' }, kindsOf)).toBeNull();
    expect(kindDataProblem('e', 'connection', { end_a: 'e', end_b: 'tie' }, kindsOf)).toBeNull();
    expect(kindDataProblem('e', 'edition', { book_id: 'e' })).toMatch(/of itself/);
  });
});
