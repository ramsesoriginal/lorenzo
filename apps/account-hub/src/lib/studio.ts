// What Studio says about running a repository (RFC 0036 §4, ADR 0202), as plain functions and
// sentences: where it is, what a role means, what a repository's state means. No DOM and nothing
// but ./types, so they run under Node in the unit tests. The words are those of identity.md §14.3.

import type { TenantRole } from './types';

// The address of a repository one works on (ADR 0428: Studio is part of /repositories now): the
// list, or one repository by its link name (slug) or id. With no `tenant` in the address, the
// page opens the workspace and not a library's shelf.
export function studioHref(repository?: string): string {
  if (!repository) return '/repositories/';

  return `/repositories/?${new URLSearchParams({ repository }).toString()}`;
}

// The address that opens the form for a new repository.
export const STUDIO_NEW_HREF = '/repositories/?new=1';

// Which half of /repositories an address asks for: the workspace of a repository one works on (a
// repository, or the form for a new one, and no library), or the page of what libraries use.
export function repositoriesMode(search: string): 'workspace' | 'shelf' {
  const query = new URLSearchParams(search);

  if (query.has('tenant')) return 'shelf';

  return query.has('repository') || query.get('new') === '1' ? 'workspace' : 'shelf';
}

// What an address asks for: a repository, or the form that makes one. Either may be absent.
export function readStudioLocation(search: string): {
  repository: string | null;
  create: boolean;
} {
  const query = new URLSearchParams(search);

  return { repository: query.get('repository'), create: query.get('new') === '1' };
}

// A role as a person reads it (RFC 0040, ADR 0194).
export function roleLabel(role: string): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'orga':
      return 'Organizer';
    case 'author':
      return 'Author';
    default:
      return role;
  }
}

export type RoleMeaning = { role: 'owner' | 'orga' | 'author'; label: string; meaning: string };

// What each role can do, written next to the people who have it, in the order of how much they can.
// Each is what the API enforces (ADR 0219): of a repository, publishing, unpublishing, inviting and
// revoking a library and changing people are an Owner's alone; an Organizer edits it and everything
// in it; an Author edits what is in it and deletes no structure.
export function roleMeanings(kind: 'play' | 'repository'): readonly RoleMeaning[] {
  if (kind === 'repository') {
    return [
      {
        role: 'owner',
        label: 'Owner',
        meaning:
          'Full control: publishes the repository, invites libraries to it, adds and removes people, and edits everything in it.',
      },
      {
        role: 'orga',
        label: 'Organizer',
        meaning:
          'Edits the repository and everything in it. Cannot publish it, invite libraries or change who works on it.',
      },
      {
        role: 'author',
        label: 'Author',
        meaning:
          'Edits what is in it: entries, stats and notes. Cannot publish it, invite libraries, delete stat groups or other structure, or change who works on it.',
      },
    ];
  }

  return [
    {
      role: 'owner',
      label: 'Owner',
      meaning:
        'Full control: adds and removes people, runs its campaigns and edits its catalog and settings.',
    },
    {
      role: 'orga',
      label: 'Organizer',
      meaning:
        'Runs the library day to day: its campaigns, its catalog and its settings. Cannot change who has a role.',
    },
    {
      role: 'author',
      label: 'Author',
      meaning:
        'Edits the catalog: items and stats. Reaches no campaign, character or player, and cannot change who has a role.',
    },
  ];
}

export type RepositoryState = {
  published: boolean;
  // "Draft", or "Published 2026-10-03": the UTC day, so it reads the same wherever it is read.
  label: string;
  explanation: string;
};

// A repository's state in words, from `TenantOut.published_at` (ADR 0118).
export function repositoryState(publishedAt: string | null): RepositoryState {
  if (publishedAt === null) {
    return {
      published: false,
      label: 'Draft',
      explanation:
        'Not published yet. Libraries it has been offered to cannot look inside it or copy it until you publish it.',
    };
  }

  return {
    published: true,
    label: `Published ${publishedAt.slice(0, 10)}`,
    explanation:
      'Published. The libraries it has been offered to can look inside it, copy it and take its updates.',
  };
}

// What a published repository's edits do to the libraries that read it, as the API has it. A private
// repository is read live (ADR 0183): a library sees what is in it when it next checks. A protected
// or public one is read through its current release (ADR 0286, ADR 0434): a library sees the state
// of that release, and an edit reaches none of them until the next release is published. Shown on a
// published repository, where it matters.
export const LIVE_NOTICE =
  'Libraries that copy from this repository see your edits when they next check for updates.';

export const RELEASE_NOTICE =
  'Libraries read this repository as of its current release. What you edit is not seen by any library until you publish a new release.';

export type LiveNotice = { pill: string; text: string; live: boolean };

// The notice for a repository's visibility (`private`, `protected` or `public`, as the profile says).
export function liveNoticeFor(visibility: string): LiveNotice {
  return visibility === 'public' || visibility === 'protected'
    ? { pill: 'By release', text: RELEASE_NOTICE, live: false }
    : { pill: 'Live', text: LIVE_NOTICE, live: true };
}

// Whether libraries read a repository through its current release and not as it is now.
export function readsRelease(visibility: string): boolean {
  return visibility === 'public' || visibility === 'protected';
}

// Whether the controls that change who works on a repository are shown: an Owner's, as the API
// has it (and bulk invite, which is gated the same).
export function canChangePeople(role: TenantRole): boolean {
  return role === 'owner';
}

// What the sentence about creating says when the account may not.
export const CREATE_NOT_OPEN = "Creating a repository isn't open to your account yet.";
