// What a campaign calls its game master (ADR 0294): the rule is packages/api-client's `gmWords`, the
// one place that decides, shared with the other apps that word a text about a campaign.
export {
  DEFAULT_GM_WORDS,
  type GmTitled,
  type GmWords,
  gmWords,
  gmWordsOfRoster as gmWordsOfBeing,
} from '@lorenzo/api-client';
