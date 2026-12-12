// The words of an Edition's own number and in-world date (ADR 0545): "Issue 14" under its name,
// the dateline Read and print set under the masthead, and what "New issue from this one" says.

type Issue = {
  kind: string;
  name: string;
  look?: string;
  issue_number?: number | null;
  issue_date?: { entity_id: string; name: string } | null;
};

/** "Issue 14", or nothing for an Edition without a number. */
export const issueLabel = (number: number | null | undefined) => (number ? `Issue ${number}` : '');

/** "Issue 14" beside a part's name, unless the name already says it ("Issue 14" itself). */
export const issueBeside = (name: string, number: number | null | undefined) => {
  const label = issueLabel(number);
  return label && name.trim() !== label ? label : '';
};

/** "No. 14 · 14 Reaping 1347", with whichever of the two is set; nothing when neither is. */
export function dateline(number: number | null | undefined, date: string | null | undefined) {
  return [number ? `No. ${number}` : '', date ?? ''].filter(Boolean).join(' · ');
}

/** Whether a part offers "New issue from this one": an Edition with a number, or a newspaper. */
export const offersNewIssue = (part: Issue) =>
  part.kind === 'edition' && (Boolean(part.issue_number) || part.look === 'newspaper');

/** How the issue a new one is made from is named in what is said: "Issue 14", or its name. */
export const issueName = (part: Issue) => issueLabel(part.issue_number) || `“${part.name}”`;

/** The name of the issue after `part`: "Issue 15" when it has a number. */
export const nextIssueName = (part: Issue) =>
  part.issue_number ? issueLabel(part.issue_number + 1) : `${part.name}, next issue`;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * What "New issue from this one" says: what the new issue shares with `from`, what it copies, and
 * what to do next.
 */
export function newIssueMessage(from: string, shared: number, copied: number) {
  const parts = [
    shared ? `Shared with ${from}: ${count(shared, 'Scene', 'Scenes')}.` : '',
    copied
      ? `Copied: ${count(copied, 'piece', 'pieces')}, which you can change without touching ${from}.`
      : '',
    'It starts private. Set its date here.',
  ];
  return parts.filter(Boolean).join(' ');
}
