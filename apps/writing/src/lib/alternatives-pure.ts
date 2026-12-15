// A slot of alternatives as the page shows it (ADR 0566): which alternative is shown, switched by
// ‹ and ›, and how the counter says it. Switching shows one; only "Use this one" chooses it.

/** The alternative to show: the one remembered, while it is still in the slot, else the used one,
 * else the first. */
export function shownAlternative(
  alternatives: readonly string[],
  chosen: string | null | undefined,
  remembered: string | null | undefined,
): string | undefined {
  if (remembered && alternatives.includes(remembered)) return remembered;
  if (chosen && alternatives.includes(chosen)) return chosen;
  return alternatives[0];
}

/** The alternative one step (-1 or 1) from `shown`, round from the last to the first; undefined
 * when there is no other. */
export function stepAlternative(
  alternatives: readonly string[],
  shown: string,
  step: -1 | 1,
): string | undefined {
  if (alternatives.length < 2) return undefined;
  const at = Math.max(0, alternatives.indexOf(shown));
  return alternatives[(at + step + alternatives.length) % alternatives.length];
}

/** "2 of 3": where the shown alternative stands among them. */
export function counterWords(alternatives: readonly string[], shown: string): string {
  return `${Math.max(0, alternatives.indexOf(shown)) + 1} of ${alternatives.length}`;
}

/** The rail's words under a slot: "3 alternatives". */
export function alternativesWords(count: number): string {
  return count === 1 ? '1 alternative' : `${count} alternatives`;
}

/** A horizontal swipe on touch, as a step: right to left shows the next. Undefined for anything
 * shorter than `least` or more up and down than across. */
export function swipeStep(dx: number, dy: number, least = 48): -1 | 1 | undefined {
  if (Math.abs(dx) < least || Math.abs(dx) < 2 * Math.abs(dy)) return undefined;
  return dx < 0 ? 1 : -1;
}

const key = (tenant: string, slot: string) => `lorenzo:writing:alternative:${tenant}:${slot}`;

/** The alternative the page showed last in this slot, in this browser. */
export function rememberedAlternative(tenant: string, slot: string): string | null {
  try {
    return localStorage.getItem(key(tenant, slot));
  } catch {
    return null;
  }
}

export function rememberAlternative(tenant: string, slot: string, telling: string) {
  try {
    localStorage.setItem(key(tenant, slot), telling);
  } catch {
    // A browser that keeps nothing shows the used one again next time.
  }
}
