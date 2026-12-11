import { renderEpistemicSection } from '@lorenzo/information-editor';
import { client } from './api';
import type { Information } from './information';
import { showsReadSection, type ViewerCharacter } from './viewerCharacters';

// A note's "Kind and certainty" where it is read (ADR 0548, addendum of 2026-12-11): the kind as
// text, and the confidence of whichever of the viewer's characters already know it. The knowers'
// rows are read only when it is opened, and so are its verdicts and retellings (ADR 0549).

/** The section for a read note, or null when it would have nothing to say. */
export function readCertainty(
  tenantId: string,
  info: Information,
  characters: readonly ViewerCharacter[],
  entityId?: string,
): HTMLElement | null {
  if (!showsReadSection(info.epistemic_kind, characters)) return null;

  return renderEpistemicSection({
    client,
    tenantId,
    readOnly: true,
    kind: info.epistemic_kind,
    knowers: [...characters],
    informationId: info.id,
    entityId,
  }).element;
}
