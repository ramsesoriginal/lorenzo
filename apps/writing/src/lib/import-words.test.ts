import { describe, expect, it } from 'vitest';
import { importDetails, importedTitle } from './import-words';

const plain = { parts: 3, chapters: 2, pictures: 1 };

describe('what an imported archive says (ADR 0565)', () => {
  it('names what was made', () => {
    expect(importedTitle('The Harbour Crier', plain)).toBe(
      'Imported “The Harbour Crier”: 2 chapters, 1 picture',
    );
    expect(importedTitle('A Scene', { parts: 1, chapters: 0, pictures: 0 })).toBe(
      'Imported “A Scene”',
    );
  });

  it('has no details when everything came back', () => {
    expect(importDetails(plain)).toEqual([]);
  });

  it('says what was not found, in plain words', () => {
    expect(
      importDetails({
        ...plain,
        new_scenes: ['The East Gate', 'The Pact'],
        viewpoints_left_out: ['Chapter 4'],
        bylines_as_names: ['Orlea'],
        passages_narrowed: ['Chapter 9', 'Chapter 9'],
        dates_left_out: ['Issue 14'],
        joined_left_out: ['Old Chapter 3'],
        pictures_left_out: 2,
      }),
    ).toEqual([
      '2 Scenes weren’t in this library, so new ones were made: “The East Gate”, “The Pact”.',
      'A viewpoint wasn’t found and was left out: in “Chapter 4”.',
      'A byline names an entry that wasn’t found, so it keeps its name as text: “Orlea”.',
      '2 passages are now readable by Authors only, because their readers weren’t found: in “Chapter 9”.',
      'An in-world date wasn’t found and was left out: “Issue 14” keeps its number.',
      'A joined chapter was left out: “Old Chapter 3”.',
      '2 pictures couldn’t be brought in and were left out.',
    ]);
  });

  it('speaks of one in the singular', () => {
    expect(
      importDetails({ ...plain, new_scenes: ['The gate'], passages_narrowed: ['Front'] }),
    ).toEqual([
      'A Scene wasn’t in this library, so a new one was made: “The gate”.',
      '1 passage is now readable by Authors only, because its readers weren’t found: in “Front”.',
    ]);
  });
});
