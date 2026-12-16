// The LIVE banner (RFC 0039 B3): says, wherever a published repository is edited, what the edits do
// to the libraries that read it. Hiding it lasts until the page is loaded again, since it is a
// notice about what editing does, not a setting.
//
// What editing does depends on how libraries read the repository (RFC 0037 section 5, ADR 0286,
// ADR 0434): a private one is read live, so they see the edits when they next check for updates;
// a protected or public one is read through its current release, so they see none of them until the
// next release is published. The banner says which, and says nothing where it cannot tell.
//
// "Edited since release X" for a public repository needs the release ledger (RFC 0037), which Bench
// does not read yet, so the banner says nothing of how many rows differ.

/** How libraries read the open repository: live, through its current release, or not at all. */
export type Reading = 'none' | 'live' | 'release';

/**
 * Which notice a repository gets, from whether it is published and its visibility as the profile
 * says it (`null` where it could not be read: a wrong notice is worse than none). A draft has
 * nobody to be live for.
 */
export function readingOf(published: boolean, visibility: string | null): Reading {
  if (!published || visibility === null) return 'none';
  return visibility === 'public' || visibility === 'protected' ? 'release' : 'live';
}

export const LIVE_TEXT =
  'Libraries that copied this repository see your edits when they next check for updates.';

export const RELEASE_TEXT =
  'Libraries read this repository as of its current release. What you edit is not seen by any library until you publish a new release.';

export class LiveBanner {
  private reading: Reading = 'none';
  private hidden = false;

  constructor(private readonly root: HTMLElement) {
    this.draw();
  }

  /** How libraries read the open repository. */
  set(reading: Reading) {
    this.reading = reading;
    this.draw();
  }

  private draw() {
    const show = this.reading !== 'none' && !this.hidden;
    this.root.hidden = !show;
    this.root.replaceChildren();
    if (!show) return;
    const pill = document.createElement('span');
    pill.className = 'pill';
    pill.textContent = this.reading === 'live' ? 'Live' : 'By release';
    const text = document.createElement('span');
    text.textContent = this.reading === 'live' ? LIVE_TEXT : RELEASE_TEXT;
    const hide = document.createElement('button');
    hide.type = 'button';
    hide.className = 'btn';
    hide.textContent = 'Hide';
    hide.addEventListener('click', () => {
      this.hidden = true;
      this.draw();
    });
    this.root.append(pill, text, hide);
  }
}
