import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEdit, continueList, indentLines, outdentLines } from "../dist/text-edit.js";

/** The text after an edit, with "|" at the caret or round the selection. */
function after(value, edit) {
  const next = applyEdit(value, edit);
  const marks = edit.selectStart === edit.selectEnd ? [edit.selectStart] : [edit.selectStart, edit.selectEnd];
  return marks.reduceRight((text, at) => text.slice(0, at) + "|" + text.slice(at), next);
}

test("Enter on a bullet starts the next bullet", () => {
  assert.equal(after("- milk", continueList("- milk", 6)), "- milk\n- |");
  assert.equal(after("* milk", continueList("* milk", 6)), "* milk\n* |");
});

test("Enter on a numbered item counts up", () => {
  assert.equal(after("9. nine", continueList("9. nine", 7)), "9. nine\n10. |");
});

test("the next item keeps the indent", () => {
  assert.equal(after("a\n    - b", continueList("a\n    - b", 9)), "a\n    - b\n    - |");
});

test("Enter in the middle of an item takes the rest to the next item", () => {
  assert.equal(after("- milk eggs", continueList("- milk eggs", 6)), "- milk\n- | eggs");
});

test("Enter on an empty item ends the list", () => {
  assert.equal(after("- milk\n- ", continueList("- milk\n- ", 9)), "- milk\n|");
  assert.equal(after("1. a\n2. ", continueList("1. a\n2. ", 8)), "1. a\n|");
});

test("a line that is not a list item is left to the browser", () => {
  assert.equal(continueList("milk", 4), null);
  assert.equal(continueList("-milk", 5), null);
  assert.equal(continueList("- milk", 1), null);
});

test("Tab at the caret adds four spaces", () => {
  assert.equal(after("ab", indentLines("ab", 1, 1)), "a    |b");
});

test("Tab on a selection indents every line it touches", () => {
  assert.equal(after("one\ntwo\nthree", indentLines("one\ntwo\nthree", 1, 6)), "|    one\n    two|\nthree");
});

test("Shift+Tab removes up to four spaces from the line start", () => {
  assert.equal(after("      ab", outdentLines("      ab", 7, 7)), "  a|b");
  assert.equal(after("  ab", outdentLines("  ab", 3, 3)), "a|b");
});

test("Shift+Tab keeps the caret on its line", () => {
  assert.equal(after("a\n    b", outdentLines("a\n    b", 4, 4)), "a\n|b");
});

test("Shift+Tab on a selection outdents every line it touches", () => {
  assert.equal(after("    one\n  two\nthree", outdentLines("    one\n  two\nthree", 2, 12)), "|one\ntwo|\nthree");
});

test("Shift+Tab with nothing to remove changes nothing", () => {
  assert.equal(outdentLines("ab", 1, 1), null);
});
