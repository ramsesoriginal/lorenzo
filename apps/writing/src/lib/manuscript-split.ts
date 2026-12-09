// Textareas normalize CRLF and their caret counts UTF-16 units. API offsets count Unicode
// code points in the untouched saved source. Translate only the chosen boundary, in one pass.
export function sourceOffset(source: string, caret: number): number {
  let displayed = 0;
  let offset = 0;
  for (const char of source) {
    if (displayed >= caret) break;
    if (char !== '\r') displayed += char.length;
    offset++;
  }
  return offset;
}
