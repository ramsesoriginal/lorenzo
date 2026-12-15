# @lorenzo/lorenzoscript-semilive-editor

A second editor for LorenzoScript, beside [`@lorenzo/lorenzoscript-editor`](../lorenzoscript-editor): the same editor object (`replaceSelection`, `apply`, `focus`, `select`, `element`, `refresh`, `destroy`; `select(start)` opens the block that holds that source offset, with the caret there, and `select(start, end)` selects up to `end` when that is in the same block), plus `moveBlock(index, by)`, which moves a block past its neighbour as Alt and an arrow do and returns false at the first or last block, so that the keys can go on to whatever holds the editor. It also takes a part of the other editor's options, so an app that passes only those changes an import and nothing else. The options it reads are `textarea`, `toolbar`, `render` and `reviewEntitySelection`, and two of its own: `markup` and `styles` (class names with a label, for the class blocks that open on the text inside them; [ADR 0553](../../docs/adr/0553-a-style-is-a-class-block-and-a-look-is-a-setting-of-the-work.md)). `layout`, `delay`, `pasteFromWord`, `findReplace`, `completeNames` and `highlight` are accepted by the type and ignored; [ADR 0512](../../docs/adr/0512-lorenzoscript-editor-paste-and-find.md), [ADR 0514](../../docs/adr/0514-lorenzoscript-editor-name-completion.md) and [ADR 0516](../../docs/adr/0516-lorenzoscript-editor-quiet-highlighting.md) say the semilive editor does not have those features yet. The design is [ADR 0494](../../docs/adr/0494-writing-moves-into-the-web-shell.md) (slice W3a) and [ADR 0511](../../docs/adr/0511-the-semilive-lorenzoscript-editor.md).

A paragraph or heading opens as the formatted field ([ADR 0538](../../docs/adr/0538-formatted-while-typing-markup-at-the-cursor.md)): it stays formatted while it is written, and a mark's markup shows only while the caret touches it. The model is the block's source string, every edit goes through it, and a test proves the stored text is byte for byte what the same edits give in a text area. With `markup: 'paragraph'`, or in a browser without `InputEvent.getTargetRanges`, the block opens as a text area holding its source, as lists, tables and code always do.

```ts
import { createEditor } from '@lorenzo/lorenzoscript-semilive-editor'; // was '@lorenzo/lorenzoscript-editor'

const editor = createEditor({ textarea, toolbar: ['bold', 'italic', 'heading', 'bullets', '|', 'undo'] });
```

What it does differently: the text is shown as paragraphs, headings, lists, tables and code blocks, formatted. The one you click, or arrow or tab into, becomes a text area holding its source, with the caret where you clicked. Enter at the end of an ordinary paragraph starts a new one, Shift+Enter is a new line in the same one, Escape closes the open one, and the arrows leave it at its edges. Words selected in a paragraph that is not open open it, the same words selected; a selection across paragraphs is one range of the text, so typing, Backspace, Delete, Enter, pasting and cutting act on all of it, and copying copies its source ([ADR 0554](../../docs/adr/0554-a-selection-across-paragraphs-is-edited-as-one.md)). Undo and redo run across paragraphs.

The original `<textarea>` stays the one place the text lives: it is hidden, holds the whole text, and gets `input` and `change` events, so an app that reads `textarea.value` is unchanged. The keys are the source editor's own (`keyAction`), the blocks are the parser's own (`blockRanges`), and the formatted paragraphs come from the same `render` option.

Styling: the package ships no CSS. The brand's `.ls-editor` and `.ls-content` apply; an app can style `.ls-semilive-blocks`, `.ls-block`, `.ls-block-open` and the open paragraph's text area, `.ls-semilive-field` ([ADR 0511](../../docs/adr/0511-the-semilive-lorenzoscript-editor.md)).

```sh
mise run //packages/lorenzoscript-semilive-editor:test
mise run //packages/lorenzoscript-semilive-editor:build   # the demo
```
