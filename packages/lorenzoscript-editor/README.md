# @lorenzo/lorenzoscript-editor

A `<textarea>` editor for [LorenzoScript](../lorenzoscript): a configurable toolbar that inserts the syntax, keyboard helpers, and a live preview. There's no WYSIWYG: you edit the source text. The design is in [RFC 0027](../../docs/rfcs/0027-lorenzoscript.md) and [ADR 0106](../../docs/adr/0106-lorenzoscript-editor-and-demo.md).

```ts
import { createEditor } from '@lorenzo/lorenzoscript-editor';

const editor = createEditor({
  textarea: document.querySelector('textarea[name="description"]')!,
  layout: 'split', // or 'tabs'
  toolbar: ['bold', 'italic', '|', 'link', 'entity'], // default: DEFAULT_TOOLBAR
  render: async (source) => { /* parse, fetch references(), render with a resolver */ },
});
```

It enhances the textarea in place, keeping its form, name, and value, so the page still works as a plain textarea without JavaScript. `editor.destroy()` puts it back.

- **Toolbar.** Action names from `ACTIONS`: `bold`, `italic`, `strike`, `sub`, `sup`, `code`, `math`, `link`, `entity`, `image`, `date`, `heading`, `quote`, `bullets`, `numbers`, `tasks`, `codeblock`, `table`, `rule`, `toc`, `footnote`, plus `undo`, `redo`, and `'|'` for a divider. Edits go through the browser's own undo.
- **Keys.** Ctrl/⌘+B, I, and K for bold, italic, and link. Enter continues a list, task list, or quote, and ends it on an empty item. Tab and Shift-Tab indent and outdent by 4 spaces. **Escape, then Tab, moves on to the next field.**
- **Preview.** Without `render`, the preview is LorenzoScript with no resolver, so entity links show as plain text. Pass your own `render`, possibly async, to look up `references()` first. An older result never replaces a newer one. The preview re-renders `delay` milliseconds (default 150) after the last keystroke.
- **Entity tool with a selection.** With `reviewEntitySelection` set, the `entity` tool calls it instead of inserting when text is selected, so the host can open its own review of that selection.

The editor object has `element` (the wrapper that holds the toolbar, the textarea and the preview), `replaceSelection(source)`, `apply(action)` (runs one of the pure actions, such as `ACTIONS.bold.run` or `blockKind(2)`, on the text and its selection, as a toolbar button does, for a toolbar of the app's own), `focus()` (back into the text, its selection as it was), `select(start, end?)` (focus in the text with those source characters selected, as an app's own undo puts the caret back), `refresh()` (renders the preview again now, for when the text was set from outside or the resolver's data changed) and `destroy()`.

Styling lives in `apps/brand` (`.ls-editor`, and `.ls-content` for rendered text anywhere); this package ships no CSS. The actions in `ACTIONS` are pure `(text, selection)` functions, exported for reuse and tested on their own. `pasteFromWord` and `findReplace` are opt-in options: pasted HTML from Word or Google Docs becomes LorenzoScript, and Ctrl/⌘+H opens find and replace ([ADR 0512](../../docs/adr/0512-lorenzoscript-editor-paste-and-find.md)). `completeNames` offers names after `[[` ([ADR 0514](../../docs/adr/0514-lorenzoscript-editor-name-completion.md)) and `highlight` shows the markers quietly ([ADR 0516](../../docs/adr/0516-lorenzoscript-editor-quiet-highlighting.md)). `keyAction` is the keyboard rules as a pure function over the same state, for a second editor to reuse ([ADR 0510](../../docs/adr/0510-lorenzoscript-editor-keys-as-a-pure-function.md)).

`editor.replaceSelection(source)` applies an explicitly chosen insertion through the same textarea edit and undo handling as the toolbar.

## Demo

```bash
mise run //packages/lorenzoscript-editor:build   # bundles demo/demo.js
```

Then open `demo/index.html`, straight from disk: it uses a pre-built script because browsers block ES modules over `file://`. It shows the editor over an in-memory stand-in for Lorenzo, with a list of what the text refers to. `mise run //packages/lorenzoscript-editor:dev` rebuilds the bundle on every change.

```bash
mise run //packages/lorenzoscript-editor:test   # the actions
mise run //packages/lorenzoscript-editor:lint   # Biome + tsc --noEmit
```
