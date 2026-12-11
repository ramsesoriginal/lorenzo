/**
 * A note's draft with its kind added only when the person changed it (RFC 0029, ADR 0547): an
 * untouched "Kind and certainty" section gives `undefined`, and then nothing about a kind is sent.
 */
export function withKind<T extends object>(
  draft: T,
  kind: string | null | undefined,
): T & { epistemicKind?: string | null } {
  return kind === undefined ? draft : { ...draft, epistemicKind: kind };
}
