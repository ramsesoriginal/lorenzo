// What an imported Writing archive says once its page opens (ADR 0565): the toast, and the lines of
// its Details, for what was not found or was left out.

export type ImportSummary = {
  parts: number;
  chapters: number;
  pictures: number;
  new_scenes?: string[];
  viewpoints_left_out?: string[];
  bylines_as_names?: string[];
  passages_narrowed?: string[];
  dates_left_out?: string[];
  joined_left_out?: string[];
  pictures_left_out?: number;
};

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const quoted = (names: string[]) => names.map((name) => `“${name}”`).join(', ');

/** The toast: what was made. */
export function importedTitle(name: string, summary: ImportSummary): string {
  const made = [
    summary.chapters ? count(summary.chapters, 'chapter', 'chapters') : '',
    summary.pictures ? count(summary.pictures, 'picture', 'pictures') : '',
  ].filter(Boolean);
  return `Imported “${name}”${made.length ? `: ${made.join(', ')}` : ''}`;
}

/** The lines of Details, in plain words; none when everything came back as it was. */
export function importDetails(summary: ImportSummary): string[] {
  const lines: string[] = [];
  const scenes = summary.new_scenes ?? [];
  if (scenes.length)
    lines.push(
      `${scenes.length === 1 ? 'A Scene wasn’t' : `${scenes.length} Scenes weren’t`} in this library, so ${
        scenes.length === 1 ? 'a new one was' : 'new ones were'
      } made: ${quoted(scenes)}.`,
    );
  const viewpoints = summary.viewpoints_left_out ?? [];
  if (viewpoints.length)
    lines.push(
      `${viewpoints.length === 1 ? 'A viewpoint wasn’t' : `${viewpoints.length} viewpoints weren’t`} found and ${
        viewpoints.length === 1 ? 'was' : 'were'
      } left out: in ${quoted(viewpoints)}.`,
    );
  const names = summary.bylines_as_names ?? [];
  if (names.length)
    lines.push(
      `${names.length === 1 ? 'A byline names' : `${names.length} bylines name`} an entry that wasn’t found, so ${
        names.length === 1 ? 'it keeps its name' : 'they keep their names'
      } as text: ${quoted(names)}.`,
    );
  const narrowed = summary.passages_narrowed ?? [];
  if (narrowed.length)
    lines.push(
      `${narrowed.length === 1 ? '1 passage is' : `${narrowed.length} passages are`} now readable by Authors only, because ${
        narrowed.length === 1 ? 'its' : 'their'
      } readers weren’t found: in ${quoted([...new Set(narrowed)])}.`,
    );
  const dates = summary.dates_left_out ?? [];
  if (dates.length)
    lines.push(
      `${dates.length === 1 ? 'An in-world date wasn’t' : `${dates.length} in-world dates weren’t`} found and ${
        dates.length === 1 ? 'was' : 'were'
      } left out: ${quoted(dates)} ${dates.length === 1 ? 'keeps its' : 'keep their'} number.`,
    );
  const joined = summary.joined_left_out ?? [];
  if (joined.length)
    lines.push(
      `${joined.length === 1 ? 'A joined chapter was' : `${joined.length} joined chapters were`} left out: ${quoted(joined)}.`,
    );
  const pictures = summary.pictures_left_out ?? 0;
  if (pictures)
    lines.push(
      `${count(pictures, 'picture', 'pictures')} couldn’t be brought in and ${
        pictures === 1 ? 'was' : 'were'
      } left out.`,
    );
  return lines;
}
