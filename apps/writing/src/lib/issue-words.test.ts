import { describe, expect, it } from 'vitest';
import {
  dateline,
  issueBeside,
  issueLabel,
  issueName,
  newIssueMessage,
  nextIssueName,
  offersNewIssue,
} from './issue-words';

describe('issue words', () => {
  it('names an issue by its number', () => {
    expect(issueLabel(14)).toBe('Issue 14');
    expect(issueLabel(null)).toBe('');
    expect(issueName({ kind: 'edition', name: 'Herald', issue_number: 14 })).toBe('Issue 14');
    expect(issueName({ kind: 'edition', name: 'Herald' })).toBe('“Herald”');
  });

  it('says the number beside a name only when the name does not', () => {
    expect(issueBeside('The Crier', 14)).toBe('Issue 14');
    expect(issueBeside('Issue 14', 14)).toBe('');
    expect(issueBeside('The Crier', null)).toBe('');
  });

  it('sets the dateline from whichever of the two is set', () => {
    expect(dateline(14, '14 Reaping 1347')).toBe('No. 14 · 14 Reaping 1347');
    expect(dateline(14, null)).toBe('No. 14');
    expect(dateline(null, '14 Reaping 1347')).toBe('14 Reaping 1347');
    expect(dateline(null, null)).toBe('');
  });

  it('offers a new issue for a numbered Edition or a newspaper', () => {
    expect(offersNewIssue({ kind: 'edition', name: 'A', issue_number: 3 })).toBe(true);
    expect(offersNewIssue({ kind: 'edition', name: 'A', look: 'newspaper' })).toBe(true);
    expect(offersNewIssue({ kind: 'edition', name: 'A', look: 'book' })).toBe(false);
    expect(offersNewIssue({ kind: 'chapter', name: 'A', issue_number: 3 })).toBe(false);
  });

  it('names the next issue', () => {
    expect(nextIssueName({ kind: 'edition', name: 'Herald', issue_number: 14 })).toBe('Issue 15');
    expect(nextIssueName({ kind: 'edition', name: 'Herald' })).toBe('Herald, next issue');
  });

  it('says what a new issue shares and copies', () => {
    expect(newIssueMessage('Issue 14', 1, 3)).toBe(
      'Shared with Issue 14: 1 Scene. Copied: 3 pieces, which you can change without touching Issue 14. It starts private. Set its date here.',
    );
    expect(newIssueMessage('Issue 14', 0, 1)).toBe(
      'Copied: 1 piece, which you can change without touching Issue 14. It starts private. Set its date here.',
    );
    expect(newIssueMessage('“Herald”', 2, 0)).toBe(
      'Shared with “Herald”: 2 Scenes. It starts private. Set its date here.',
    );
  });
});
