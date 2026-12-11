# Information editor

Small framework-free controls for information bundles, shared by the apps that edit information.
The API remains the authority for editing and reading. See
[RFC 0044](../../docs/rfcs/0044-facts-audiences-and-information-bundles.md) and
[ADR 0304](../../docs/adr/0304-atomic-information-audiences.md). The controls take the app's
`LorenzoClient` from [`@lorenzo/api-client`](../api-client).

- `renderAudienceControl`: the audience editor. It inspects recipients only when opened. Saving
  replaces the explicit audience atomically with the version read when the control opened. A stale
  edit preserves the selection and asks the editor to reopen it. `audienceWithRecipients` is the
  normalisation it applies to a selection.
- `renderBundleEditor`, `renderInformationPayloads`, `validatePicture`: editing and reading a
  bundle's ordered text and picture payloads, and bounding an acquired image before it is staged.
- `saveInformationBundle`, `sameBundle`, `initialText` / `INITIAL_TEXT`: saving an ordered bundle
  without replacing unknown payloads or broadening its audience, and comparing contents. Types:
  `Information`, `Payload`, `DraftPayload`, `BundleFields`, `BundleReceipt`.
- `renderEpistemicSection`: a collapsed "Kind and certainty" section, placed after the text,
  with nothing chosen ([RFC 0029](../../docs/rfcs/0029-epistemic-status-of-information.md) BL13).
  It reads the library's kinds as suggestions only when opened. Given `knowers` (the characters the
  reader plays) and a saved `informationId`, it offers the confidence of those that already know the
  note: that character straight away when there is one, a choice of character first when there are
  several, nothing when none does. `readOnly` shows the kind as text, for where a note is read
  (ADR 0548, addendum of 2026-12-11). Its `kind()` goes into `saveInformationBundle` as
  `epistemicKind`; `undefined` (unchanged) sends nothing, so a plain note costs what it did.
  `normalizeKind`, `parseConfidence` and `confidenceWords` are the rules it applies.
  Given a saved `informationId`, opening it also reads the note's verdicts and retellings once
  (`renderLinks`, [ADR 0549](../../docs/adr/0549-verdicts-and-derivations.md), addendum of
  2026-12-11): the reader's outcome ("Outcome: Refuted", words in `OUTCOME_LABELS`), then "Verdicts
  on this note", "Used as evidence for", "Retells" and "Retold by", each naming the other note, the
  heads marked "(current)". Unless `readOnly`, it offers "Add verdict" (or "Replace verdict", which
  supersedes the newest visible head), "Add retelling source" and a "Remove" per link; a refusal is
  shown and changes nothing. Its note picker offers the notes on `entityId`'s entry first, then the
  library newest first, narrowed by kind, with "More notes"; never the note itself.

Run `mise run //packages/information-editor:test` and `:lint`.
