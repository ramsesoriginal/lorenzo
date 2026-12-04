# P5 Kai, round 2 (returned as text; saved by the moderator)

## Verdict

I would switch today at 1440 and 834: colour stays in its four places, there are keyboard paths into the bar, the card and the block menu, and focus survives every move I tried. Three things stop me on a phone:

- Details is broken at 430.
- Leave focus hides under the phone bar.
- Toasts still cover the bar.

One keyboard bug stops me everywhere: Shift+F10, then "Split at the cursor", never splits.

## Findings

| #   | Screen              | What happens                                                                                                                                                                                     | Expected                                | Severity | RFC                   | Tested            |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | -------- | --------------------- | ----------------- |
| N1  | Details, 430        | The sheet renders 32px wide at the right edge, with only the × visible, and the page shifts left. Cause: an absolutely placed `grid-column: 3` resolves `left: 0` against the empty third column | A bottom sheet across the full width    | blocker  | M16, D26, principle 5 | tested            |
| N2  | Block menu via keys | Shift+F10, then "Split at the cursor", always answers "Not split" because the caret is reset to 0. The grip path splits correctly                                                                | Split at the caret                      | major    | M7, principle 4       | tested            |
| N3  | Entry card          | A click on an underlined name in Write never opened the card; Alt+Enter does                                                                                                                     | A click opens the card                  | major    | M11                   | tested (headless) |
| N4  | Focus, 430          | While writing, Leave focus sits under the phone bar, then fades. With no Esc key, a phone user cannot get out                                                                                    | Exit above the bar, or in it            | major    | M18, decision 1       | tested            |
| N5  | Toasts, 430         | The toast covers the phone bar and the Done/Cancel row of the Share sheet                                                                                                                        | Above the bar; never over a modal sheet | major    | D26                   | tested            |
| N6  | Write, block move   | `.rw-block` is `display: contents`, so `flip()` skips it; Alt+Up/Down jumps without motion                                                                                                       | 260ms FLIP, as on the rail              | minor    | principle 10          | tested            |
| N7  | Details, 1440       | Esc does not close the side panel, although its button says "Close details (Esc)"; it closes only at 1199 and below                                                                              | Esc closes it at every width            | minor    | D26                   | tested            |
| N8  | Error toast         | "Not split" stays across chapter changes, Home and a new account, and sits over "+ Add"                                                                                                          | Dismissed when you leave its place      | minor    | D26                   | tested            |
| N9  | Write               | End in a paragraph ending with a footnote puts the caret before the hidden `^[…]`                                                                                                                | End means after the note                | minor    | answer 1(b)           | tested            |
| N10 | Touch targets       | Still small: "+ Add" is 82×36 at 834; Share radio rows are 36 high; Details "Not set" is 41 wide; the footnote mark in Read is 14×12; Home filter chips are 42 high                              | 44px under a coarse pointer             | minor    | A4                    | tested            |
| N11 | Find                | A hit inside a footnote opens its chapter with nothing selected                                                                                                                                  | The note's words selected               | minor    | M15                   | tested            |
| N12 | 834 touch           | Every block shows its grip at once; the floating bar will meet the native copy/paste callout                                                                                                     | One grip; the bar below on touch        | polish   | M4, M5                | tested / inferred |
| N13 | Menus               | axe `region` (moderate) on `#menu`                                                                                                                                                               |                                         | polish   |                       | tested            |

**Earns its pixels:**

- Cut the dashed "Name it" chip, and make the title the field.
- Cut "Who can see…" from the floating bar, because the margin mark and the block menu already have it.
- On touch, show one grip.
- On the phone, merge Leave focus into the phone bar.

## What works

- The focus contract.
- Alt+F10 into the bar, and Alt+Enter for the card.
- The grouped block menu that opens upward.
- The D13 strips.
- The pending chip.
- The rail made `inert` when closed.
- One back arrow.
- The head capped to the page at 2200.
- Strict chroma: colour only in its four places.
- Motion that respects reduced motion.

## Round 1, rechecked

Fixed: 1, 2, 3, 5, 6 (by key; a click now fails, N3), 7, 8, 9, 10 (the Shift+F10 path is broken, N2), 11, 13, 18, 20, 21, 24.
Partly: 4 (the phone exit, N4), 12 (N10), 14 (Details at 430, N1), 15 (footnote hits, N11), 16 (the bar shows on focus without a keyboard), 22 (the bar covers one line at 834).
Still there: 17 (toasts over the phone bar), 19 (Compare in two columns at 834), 23 (axe region, shell).
