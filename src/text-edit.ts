// What Tab and Enter do in a text box. Pure functions: they work out an
// edit from the field's text and selection, and the caller applies it.

/** One level of indent. A tab in pasted text becomes this too. */
export const INDENT = "    ";

/** Replace `from`..`to` with `insert`, then select `selectStart`..`selectEnd`. */
export interface TextEdit {
  from: number;
  to: number;
  insert: string;
  selectStart: number;
  selectEnd: number;
}

export function applyEdit(value: string, edit: TextEdit): string {
  return value.slice(0, edit.from) + edit.insert + value.slice(edit.to);
}

function lineStart(value: string, at: number): number {
  return value.lastIndexOf("\n", at - 1) + 1;
}

function lineEnd(value: string, at: number): number {
  const end = value.indexOf("\n", at);
  return end === -1 ? value.length : end;
}

/** Indent, then "-", "*" or a number and a full stop, then a space, then the item. Example: "  12. eggs". */
const LIST_ITEM = /^([ \t]*)(?:([-*])|(\d+)\.) (.*)$/;

/**
 * Enter on a list item: start the next item, or end the list when the item
 * is empty. Null when the caret is not on a list item.
 *
 *   "- milk|"   ->  "- milk\n- |"
 *   "3. eggs|"  ->  "3. eggs\n4. |"
 *   "- |"       ->  "|"
 */
export function continueList(value: string, caret: number): TextEdit | null {
  const start = lineStart(value, caret);
  const item = LIST_ITEM.exec(value.slice(start, caret));
  if (!item) {
    return null;
  }

  const [, indent, bullet, number, written] = item;
  const rest = value.slice(caret, lineEnd(value, caret));
  if (written.trim() === "" && rest.trim() === "") {
    return { from: start, to: caret, insert: "", selectStart: start, selectEnd: start };
  }

  const marker = bullet ?? Number(number) + 1 + ".";
  const insert = "\n" + indent + marker + " ";
  const next = caret + insert.length;
  return { from: caret, to: caret, insert, selectStart: next, selectEnd: next };
}

/** Tab: indent at the caret, or every line the selection touches. */
export function indentLines(value: string, start: number, end: number): TextEdit {
  if (start === end) {
    const next = start + INDENT.length;
    return { from: start, to: start, insert: INDENT, selectStart: next, selectEnd: next };
  }

  const from = lineStart(value, start);
  const to = lineEnd(value, end);
  const insert = value
    .slice(from, to)
    .split("\n")
    .map((line) => INDENT + line)
    .join("\n");
  return { from, to, insert, selectStart: from, selectEnd: from + insert.length };
}

/** Shift+Tab: take one indent, or what there is of it, off every line the selection touches. Null when there is none. */
export function outdentLines(value: string, start: number, end: number): TextEdit | null {
  const from = lineStart(value, start);
  const to = lineEnd(value, end);
  const lines = value.slice(from, to).split("\n");
  const removed = lines.map((line) => Math.min(INDENT.length, line.length - line.trimStart().length));
  const insert = lines.map((line, i) => line.slice(removed[i])).join("\n");
  if (insert.length === to - from) {
    return null;
  }

  if (start === end) {
    const caret = Math.max(from, start - removed[0]);
    return { from, to, insert, selectStart: caret, selectEnd: caret };
  }
  return { from, to, insert, selectStart: from, selectEnd: from + insert.length };
}
