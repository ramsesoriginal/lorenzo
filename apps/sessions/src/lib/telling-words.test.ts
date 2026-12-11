import { expect, it } from 'vitest';
import { aboutOf, placeOf } from './telling-words';

const part = (name: string, kind: 'book' | 'edition' | 'chapter') => ({ id: name, name, kind });

it('names where a telling stands, an Edition named as its Book once', () => {
  expect(placeOf({ within: [part('Journeys', 'book'), part('Journeys', 'edition')] })).toBe(
    'Journeys',
  );
  expect(
    placeOf({
      within: [part('Journeys', 'book'), part('Revised', 'edition'), part('Night', 'chapter')],
    }),
  ).toBe('Journeys › Revised › Night');
  expect(placeOf({ within: [] })).toBe('');
});

it('says whose text a telling has and from whose viewpoint', () => {
  expect(
    aboutOf({
      id: 't',
      name: 'By night',
      own_text: false,
      viewpoint: { id: 'b', name: 'The ferryman' },
      within: [part('Night', 'chapter')],
    }),
  ).toBe('In Night · the Scene’s text · from The ferryman’s viewpoint');
  expect(aboutOf({ id: 't', name: 'Loose', own_text: true, viewpoint: null, within: [] })).toBe(
    'Not placed in a book yet · its own text',
  );
});
