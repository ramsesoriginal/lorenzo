# 0541 - The status bar's parts can be buttons

Status: accepted, 2026-12-07, with the maintainer's approval of the design. RFC 0058 Q3 (answered by the maintainer on 2026-12-04: "The status bar's word count can be clicked … The status bar may carry other functions of the work where that makes sense"). A small additive option in `@lorenzo/app-shell`; the shell's keyboard model and layout are unchanged.

## Context

`statusBar({ sync, meta, syncedAt })` draws the sync state and one line of plain text (`meta`, in `[data-shell-meta]`), such as a word count. Writing wants:

- the word count to open Count (goals, the timer; M17);
- a "N links here" part that lists the links to this chapter (the backlinks of WR12 B5).

Text cannot be clicked or reached by the keyboard.

## Decision

**`statusBar` takes an optional `parts` array** next to `meta`. Each part is `{ id, text, icon?, label?, onActivate? }`:

- **With `onActivate`:** it is drawn as a quiet button (the shell's status-bar button look, 24px high, 44px under `pointer: coarse`). It is reached by Tab, and runs on click, Enter or Space.
- **Without `onActivate`:** it is text, as `meta` is now.
- **`label`:** the accessible name when the visible text is short. It must start with the visible text.

**The behaviour around the parts:**

- Parts keep their order. Below the phone width, only the parts flagged `phone: true` show.
- `meta` keeps working; an app may pass one or the other.
- Calling `statusBar` again replaces the parts. Passing `parts: []` clears them.

**Writing's parts:**

- "<n> words" opens Count in Details.
- "<n> links here" opens the list of links to this chapter.

## Consequences

- No app changes unless it opts in. The generated typings and the shell's tests gain the option.
- A status-bar part is never the only way to an action. Count and the links are also in ⋯, Details and the palette, as the shell's "power is added, never required" rule asks.
