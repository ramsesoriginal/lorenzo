import type { Information } from '@lorenzo/information-editor';
// What the command layer needs from a server, as a small interface. The real one is built on the
// typed client (lib/transport.ts); the sample one keeps everything in memory (core/sample.ts).

export interface EntrySummary {
  id: string;
  name: string;
  kinds: string[];
  /** Its direct parents: where it shows in the tree. */
  parentIds: string[];
}

/**
 * The kinds an author gives or takes away here: those that need no data of their own, which any
 * entry takes beside its others (ADR 0557), in the API's order, given as commands. The kinds
 * that need data of their own are `DATA_KINDS`.
 */
export type EditableKind =
  | 'item'
  | 'being'
  | 'fact'
  | 'clock'
  | 'event'
  | 'book'
  | 'carrier'
  | 'chapter'
  | 'scene'
  | 'location'
  | 'feature';
export const EDITABLE_KINDS: readonly EditableKind[] = [
  'item',
  'being',
  'fact',
  'clock',
  'event',
  'book',
  'carrier',
  'chapter',
  'scene',
  'location',
  'feature',
];

/** Every kind, in the order the API lists an entry's kinds (`_KINDS`, ADR 0557). */
export const KIND_ORDER: readonly string[] = [
  'item',
  'item_instance',
  'being',
  'character',
  'fact',
  'calendar',
  'clock',
  'calendar_period',
  'event',
  'observance',
  'book',
  'carrier',
  'edition',
  'chapter',
  'scene_telling',
  'scene',
  'scene_appearance',
  'session',
  'location',
  'map',
  'connection',
  'relationship',
  'social_web',
  'feature',
  'feature_instance',
];

/** Why an entry with `kinds` can't be given `kind` here, or null when it can. */
export function kindRefused(kinds: readonly string[], kind: EditableKind): string | null {
  if (kind === 'item' && kinds.includes('item_instance'))
    return 'An inventory item is not an item of the catalog.';
  return null;
}

/**
 * The kinds that need data of their own when given (ADR 0559, ADR 0560, ADR 0563), in the API's
 * order. Given here through a small form, online; taken away like any other. The play kinds
 * (session, item_instance, character, feature_instance) are not given here.
 */
export type DataKind =
  | 'calendar'
  | 'calendar_period'
  | 'observance'
  | 'edition'
  | 'scene_telling'
  | 'scene_appearance'
  | 'map'
  | 'connection'
  | 'relationship'
  | 'social_web';
export const DATA_KINDS: readonly DataKind[] = [
  'calendar',
  'calendar_period',
  'observance',
  'edition',
  'scene_telling',
  'scene_appearance',
  'map',
  'connection',
  'relationship',
  'social_web',
];

/** The layouts a social web is drawn in (the API's `layout`). */
export const WEB_LAYOUTS = [
  'circle',
  'radial',
  'stress',
  'forceatlas2',
  'manual',
  'layered',
] as const;

/** What giving a data kind sends: the fields of `PUT .../kinds/{kind}` it rests on. */
export interface KindData {
  system?: Record<string, unknown>;
  end_a?: string;
  end_b?: string;
  one_way?: boolean;
  definition?: Record<string, unknown>;
  calendar_id?: string;
  year?: number;
  segment?: string;
  day?: number;
  parent_period_id?: string;
  rule?: { segment: string; day: number; when: { every: number; offset: number } };
  book_id?: string;
  scene_id?: string;
  layout?: (typeof WEB_LAYOUTS)[number];
}

/** Each data kind's fields, and which of them it cannot be given without. */
export const KIND_FIELDS: Record<
  DataKind,
  { fields: readonly (keyof KindData)[]; required: readonly (keyof KindData)[] }
> = {
  calendar: { fields: ['definition'], required: ['definition'] },
  calendar_period: {
    fields: ['calendar_id', 'year', 'segment', 'day', 'parent_period_id'],
    required: ['calendar_id', 'year'],
  },
  observance: { fields: ['calendar_id', 'rule'], required: ['calendar_id', 'rule'] },
  edition: { fields: ['book_id'], required: ['book_id'] },
  scene_telling: { fields: ['scene_id'], required: ['scene_id'] },
  scene_appearance: { fields: ['scene_id'], required: ['scene_id'] },
  map: { fields: ['system'], required: ['system'] },
  connection: { fields: ['end_a', 'end_b', 'one_way'], required: ['end_a', 'end_b'] },
  relationship: { fields: ['end_a', 'end_b', 'one_way'], required: ['end_a', 'end_b'] },
  social_web: { fields: ['layout'], required: ['layout'] },
};

const unset = (v: unknown) => v === undefined || v === null || v === '';

/** The body of `PUT .../kinds/{kind}`: the kind's own fields that are set, nothing else. */
export function kindBody(kind: DataKind, data: KindData): KindData {
  const body: Record<string, unknown> = {};
  for (const field of KIND_FIELDS[kind].fields) {
    const value = data[field];
    if (!unset(value)) body[field] = value;
  }
  return body as KindData;
}

/**
 * Why the entry `id` cannot be given `kind` with `data`, in words, or null when it can be sent.
 * `kindsOf` says what another entry is, as far as the list knows. The server checks the rest.
 */
export function kindDataProblem(
  id: string,
  kind: DataKind,
  data: KindData,
  kindsOf: (id: string) => readonly string[] = () => [],
): string | null {
  const stray = Object.entries(data)
    .filter(([f, v]) => !unset(v) && !KIND_FIELDS[kind].fields.includes(f as keyof KindData))
    .map(([f]) => f);
  if (stray.length) return `${stray.join(', ')} do not belong to ${kind.replace('_', ' ')}.`;
  const missing = KIND_FIELDS[kind].required.filter((f) => unset(data[f]));
  if (missing.length) return `Choose ${missing.map((f) => FIELD_WORDS[f]).join(' and ')} first.`;
  if (kind === 'relationship') {
    for (const end of [data.end_a, data.end_b] as string[]) {
      if (end === id) return 'A relationship cannot be one of its own ends.';
      if (kindsOf(end).includes('relationship'))
        return 'An end of a relationship is never a relationship.';
    }
  }
  if (kind === 'edition' && data.book_id === id) return 'An Edition cannot be of itself.';
  if (kind === 'calendar_period' && !unset(data.day) && unset(data.segment))
    return 'A day needs its segment.';
  return null;
}

const FIELD_WORDS: Record<keyof KindData, string> = {
  system: 'the sheet',
  end_a: 'one end',
  end_b: 'the other end',
  one_way: 'the direction',
  definition: 'the definition',
  calendar_id: 'the calendar',
  year: 'the year',
  segment: 'the segment',
  day: 'the day',
  parent_period_id: 'the parent period',
  rule: 'the rule',
  book_id: 'the book',
  scene_id: 'the scene',
  layout: 'the layout',
};

/** A piece of text on an entry: its description, or a note. LorenzoScript, kept as written. */
export interface TextDoc {
  /** The whole ordered bundle; legacy/sample mirrors may contain only the first text. */
  information?: Information;
  /** The information's id (made by the client for a new one, ADR 0222). */
  id: string;
  /** The payload that holds the text, which is what an edit writes to. */
  payloadId: string;
  title: string;
  text: string;
  /** What `If-Match` wants on an edit of the text. */
  version: string | null;
  /**
   * Whether the text is Everyone's: a library that copies the repository gets it, and a person
   * looking inside it before copying may read it (RFC 0038 section 5). Otherwise it is GM only.
   */
  isPublic: boolean;
}

import type { Formula } from './formulas';

/** An entry a link name stands for (`GET .../entities/resolve`). */
export interface ResolvedEntry {
  href?: string | null;
  slug: string;
  id: string;
  name: string;
  kinds: string[];
}

/** A piece of information, on another entry, whose text links to an entry or shows its picture. */
export interface Backlink {
  /** The entry the information is about. */
  entryId: string;
  name: string;
  kinds: string[];
  informationId: string;
  title: string;
  /** `description`, `note`, … */
  type: string;
}

/** A formula an entry holds itself, with the version to send back when replacing or removing it. */
export interface HeldFormula {
  entryId: string;
  statId: string;
  formula: Formula;
  /** The `If-Match` of a write to it (a weak ETag of its `updated_at`). */
  version: string;
}

/** What a stat works out to on an entry, tried with a formula that is not saved. */
export interface Preview {
  value: StatScalar | null;
  /** `computed`: by the formula; `direct`: a value of its own wins; `unset`: nothing to read. */
  source: 'computed' | 'direct' | 'unset';
  /** What the formula read. */
  inputs: { name: string; value: StatScalar | null }[];
}

/** A group of stats in the repository's vocabulary. */
export interface StatGroup {
  id: string;
  name: string;
}

/** How a stat's value is typed (the API's `value_type`). */
export type StatType = 'int' | 'float' | 'text' | 'bool' | 'enum';
export type StatScalar = string | number | boolean;

/** A stat the repository defines: what an entry can have a value for. */
export interface StatDef {
  id: string;
  name: string;
  type: StatType;
  /** The allowed values of an enum stat, in order. */
  enumValues: string[];
  /** The id of each allowed value, in the same order, so one can be renamed (K6). */
  enumIds?: string[];
}

/** A page of `readEffectiveStats`. */
export interface EffectivePage {
  items: { entryId: string; stats: { statId: string; value: StatScalar; own: boolean }[] }[];
  pages: number;
}

/** One stat on an entry, as the server resolved it. `own` false means it is inherited. */
export interface StatValue {
  statId: string;
  name: string;
  /** The effective value; null for an own value just cleared, whose inherited one is not known here. */
  value: StatScalar | null;
  own: boolean;
  /** A formula decided it: it is not a value of its own to copy or to clear (K4). */
  computed?: boolean;
}

/** Whether a stat of this type can be written from Bench: every type can. */
export const canEditStat = (_type: StatType): boolean => true;

/** Fields whose base is read only when their editor opens or a command is sent. */
export type EntryFieldTarget =
  | { kind: 'information-audience' | 'entry-audience' | 'payload-order'; id: string }
  | { kind: 'fact-about'; id: string; subjectId: string };
export type FieldSnapshot = { value: string | boolean; version: string | null };
export const fieldKey = (target: EntryFieldTarget): string =>
  `${target.kind}:${target.id}${target.kind === 'fact-about' ? `:${target.subjectId}` : ''}`;

/** An entry as the server last said it was. `etag` is what `If-Match` wants on a write. */
export interface EntryState {
  fieldSnapshots?: Record<string, FieldSnapshot>;
  id: string;
  name: string;
  kinds: string[];
  parentIds: string[];
  childIds: string[];
  /** The one description, if it has one the caller may read. */
  description: TextDoc | null;
  notes: TextDoc[];
  stats: StatValue[];
  /** The name a LorenzoScript link calls it by, if it has one (`[[Name]]` is its slug). */
  slug: string | null;
  etag: string | null;
}

/** What the API accepts as a link name (ADR 0107): a letter or digit first, then letters, digits, `_`, `-`. */
const LINK_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Why this cannot be a link name, in words, or null when it can. */
export function slugProblem(text: string): string | null {
  if (text.length > 100) return 'A link name is at most 100 characters.';
  if (!LINK_NAME.test(text))
    return 'Use letters, digits, - and _ only, starting with a letter or a digit.';
  return null;
}

/** What a create of a piece of text sends: a description (one per entry) or a note. */
export interface NewText {
  id: string;
  type: 'description' | 'note';
  title: string;
  text: string;
}

/** What a create sends. The id is the client's own (ADR 0222): sent twice, it is made once. */
export interface NewEntry {
  id: string;
  name: string;
  kinds: string[];
  parents: string[];
  /** The link name to give it, which is dropped if another entry already has it. */
  slug?: string | null;
}

/** Only an item has a name that can be changed so far. */
export const canRename = (kinds: readonly string[]): boolean =>
  kinds.includes('item') || kinds.includes('fact');

/**
 * An entry can be duplicated when it is made of kinds `POST /entities` makes: an item, a being, a
 * fact, or none. An inventory item and a character are made by their own routes (ADR 0217).
 */
export const canDuplicate = (kinds: readonly string[]): boolean =>
  kinds.every((k) => (EDITABLE_KINDS as readonly string[]).includes(k));

/** An inventory item's one parent changes through its own route, not here. */
export const canSetParents = (kinds: readonly string[]): boolean =>
  !kinds.includes('item_instance');

/** One relationship an entry is an end of, for the Relations pane. */
export interface RelationRow {
  id: string;
  name: string;
  oneWay: boolean;
  endA: { id: string; name: string };
  endB: { id: string; name: string };
}

export interface Transport {
  readField?(target: EntryFieldTarget): Promise<FieldSnapshot>;
  writeField?(
    entryId: string,
    target: EntryFieldTarget,
    value: string | boolean,
    version: string | null,
  ): Promise<EntryState>;

  listEntries(): Promise<EntrySummary[]>;
  listStatDefinitions(): Promise<StatDef[]>;
  /**
   * The entries these link names stand for; a name nothing holds is left out. A `my/name` stands
   * for the item held by the being the entry `from` belongs to (ADR 0240); it comes back as asked.
   */
  resolveSlugs(slugs: string[], from?: string): Promise<ResolvedEntry[]>;
  resolveCalendars?(expressions: string[]): Promise<Map<string, { text: string; href: string }>>;
  /** The relationships the reader may see that have this entry as an end (ADR 0399). Optional: a
   * transport with no relationships, as the sample, leaves the Relations pane saying so. */
  relationshipsOf?(entryId: string): Promise<RelationRow[]>;
  getEntry(id: string): Promise<EntryState>;
  /** What links to the entry: the texts, on other entries, that name its link name. */
  backlinks(entryId: string): Promise<Backlink[]>;
  /** The formulas the entry holds itself. */
  listFormulas(entryId: string): Promise<HeldFormula[]>;
  /** What the stat works out to on the entry with this formula, or (`null`) with what it has. */
  previewFormula(entryId: string, statId: string, formula: Formula | null): Promise<Preview>;
  /** Gives the entry the formula for the stat, replacing its own (`version` is its `If-Match`). */
  setFormula(
    entryId: string,
    statId: string,
    formula: Formula,
    version: string | null,
  ): Promise<HeldFormula>;
  /** Takes the entry's own formula for the stat away. */
  clearFormula(entryId: string, statId: string, version: string): Promise<void>;
  /** The entries that hold a formula that reads the stat. */
  formulaDependents(statId: string): Promise<{ entryId: string; statId: string }[]>;
  listStatGroups(): Promise<StatGroup[]>;
  createStatGroup(name: string): Promise<StatGroup>;
  createStat(def: {
    name: string;
    groupId: string;
    type: StatType;
    enumValues: string[];
  }): Promise<StatDef>;
  deleteStat(statId: string): Promise<void>;
  /** Renames a stat (K6). Refused when the name is taken, or the API reads the stat by name. */
  renameStat(statId: string, name: string): Promise<StatDef>;
  /** Renames one allowed value of an enum stat; every stored copy of it follows (K6). */
  renameEnumValue(statId: string, valueId: string, value: string): Promise<StatDef>;
  /** How many libraries hold a copy of a row of this repository: a number, never which (K9). */
  countLibraries(kind: 'entry' | 'stat' | 'stat-group', id: string): Promise<number>;
  /** Deletes an entry from the repository. Nothing a library copied is touched (K9). */
  deleteEntry(entryId: string, version: string | null): Promise<void>;
  /**
   * One page of the effective values of some stats on every entry, in the list's order, in one
   * request (K7): for each entry the stats it has a value for, and whether it holds each itself.
   */
  readEffectiveStats(statIds: string[], page: number): Promise<EffectivePage>;
  /**
   * The entry's main picture as a URL an image can show (a `blob:` one, fetched with the sign-in),
   * or `null` when it has none or it cannot be seen.
   */
  pictureOf(id: string): Promise<string | null>;
  /** Sets the entry's main picture, or replaces it. The server refuses a file it does not take. */
  setPicture(id: string, file: File): Promise<void>;
  /** Takes the entry's main picture away; nothing to take away is fine. */
  clearPicture(id: string): Promise<void>;
  /** Makes the entry (or, if it is already there under this id, returns it) and answers with it. */
  createEntry(entry: NewEntry): Promise<EntryState>;
  /** Writes, and answers with the entry as it is after (a fresh `etag` included). */
  setName(id: string, name: string, etag: string | null): Promise<EntryState>;
  setParents(id: string, parentIds: string[], etag: string | null): Promise<EntryState>;
  /**
   * Puts the entry's notes in this order. Information that is not one of them keeps its place, and
   * a note this list does not know of stays where it was. Answers with the entry as it is after.
   */
  setNoteOrder(id: string, noteIds: string[]): Promise<EntryState>;
  /**
   * Makes one of the entry's notes Everyone's (`true`) or GM only (`false`). Answers with the entry as
   * it is after.
   */
  setNotePublic(id: string, noteId: string, isPublic: boolean): Promise<EntryState>;
  /** Gives the entry a link name, or with `null` takes it away. A name another entry has is refused. */
  setSlug(id: string, slug: string | null): Promise<EntryState>;
  /**
   * Sets the entry's own value for a stat, or with `null` removes it so the entry inherits again.
   * Answers with the entry as it is after (a fresh `etag` included).
   */
  setStat(
    id: string,
    stat: { id: string; type: StatType },
    value: StatScalar | null,
    etag: string | null,
  ): Promise<EntryState>;
  /** Gives the entry a kind, or takes it away. Answers with the entry as it is after. */
  setKind(id: string, kind: EditableKind, on: boolean, etag: string | null): Promise<EntryState>;
  /**
   * Gives the entry a kind that needs data of its own, with that data (`kindBody`), or with `null`
   * takes it away. Online, not queued: the server's refusal is shown where the data was chosen.
   */
  setDataKind(
    id: string,
    kind: DataKind,
    data: KindData | null,
    etag: string | null,
  ): Promise<EntryState>;
  /** Makes a description or a note on the entry under its own id, or finds it already there. */
  createText(entryId: string, text: NewText): Promise<void>;
  removePicturePayload?(payloadId: string, version: string): Promise<void>;
  payloadFile?(payloadId: string, version: string): Promise<string>;
  appendPicture?(
    informationId: string,
    payloadId: string,
    file: File,
    version: string,
  ): Promise<void>;
  /** Appends the first text to an information that previously held images only. */
  appendText?(
    informationId: string,
    payloadId: string,
    text: string,
    version: string,
  ): Promise<void>;
  /** Replaces the text of a payload. `version` is its `If-Match`. */
  setText(payloadId: string, text: string, version: string | null): Promise<void>;
}

/** There is no connection: the command stays waiting and is tried again. */
export class OfflineError extends Error {
  constructor(message = 'No connection.') {
    super(message);
    this.name = 'OfflineError';
  }
}

/** The server said no. `precondition` is a stale `If-Match`: the entry changed since it was read. */
export class RefusedError extends Error {
  readonly precondition: boolean;
  constructor(message: string, precondition = false) {
    super(message);
    this.name = 'RefusedError';
    this.precondition = precondition;
  }
}

/** A number as the API reads a float: `3.0`, not `3`, which it reads as a whole number. */
export function decimalText(n: number): string {
  return Number.isInteger(n) ? `${n}.0` : String(n);
}

/** What a decimal stat accepts typed: a number with an optional point, no exponent. */
export function parseDecimal(text: string): number | null {
  const t = text.trim().replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
