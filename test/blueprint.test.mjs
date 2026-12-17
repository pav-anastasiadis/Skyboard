import assert from "node:assert/strict";
import { test } from "node:test";
import { inkFor, isBlueprintName, layoutInfo, newInfoPanel, themeOf } from "../dist/blueprint.js";
import { normalizeBoard } from "../dist/store.js";

const layer = (name, extra = {}) => ({ id: name, name, visible: true, locked: false, objects: [], ...extra });
const board = (...layers) => ({ format: "whiteboard-board", version: 4, layers });

test("any way of typing the name counts", () => {
  for (const name of ["Blueprint", "blueprint", "BLUEPRINT", "Blue Print", " blue-print ", "Blue_Print!", "blüeprint"]) {
    assert.equal(isBlueprintName(name), true, name);
  }
});

test("other names do not count", () => {
  for (const name of ["", "Layer 1", "Blueprints", "My blueprint", "Blue", "Blueprint 2b"]) {
    assert.equal(isBlueprintName(name), false, name);
  }
});

test("the board is a blueprint while a visible layer has the name", () => {
  assert.equal(themeOf(board(layer("Layer 1"))), "paper");
  assert.equal(themeOf(board(layer("Layer 1"), layer("Blue print"))), "blueprint");
  assert.equal(themeOf(board(layer("Layer 1"), layer("Blueprint", { visible: false }))), "paper");
});

test("only the default black ink turns white, and only on a blueprint", () => {
  assert.equal(inkFor("#1b1f23", "blueprint"), "#ffffff");
  assert.equal(inkFor("#1B1F23", "blueprint"), "#ffffff");
  assert.equal(inkFor("#d62839", "blueprint"), "#d62839");
  assert.equal(inkFor("#1b1f23", "paper"), "#1b1f23");
});

test("the title runs the full width and the rest go two to a line", () => {
  const cells = layoutInfo(newInfoPanel("2026-12-17").rows);
  assert.deepEqual(
    cells.map(({ column, line, wide }) => [column, line, wide]),
    [[0, 0, true], [0, 1, false], [1, 1, false], [0, 2, false], [1, 2, false]],
  );
  // A last row with no neighbour takes the whole line.
  assert.equal(layoutInfo(newInfoPanel("x").rows.slice(0, 4))[3].wide, true);
});

test("a board keeps its title block when it is read back", () => {
  const info = newInfoPanel("2026-12-17");
  assert.deepEqual(normalizeBoard({ ...board(layer("Blueprint")), info }).info, info);
});

test("a board without a title block opens without one", () => {
  assert.equal(normalizeBoard(board(layer("Layer 1"))).info, undefined);
});

test("a damaged title block is dropped and the board still opens", () => {
  const damaged = [
    "nonsense",
    { visible: true, corner: "middle", rows: [] },
    { visible: true, corner: "top-left", rows: [{ label: 1, value: "x" }] },
    { visible: true, corner: "top-left", rows: "none" },
  ];
  for (const info of damaged) {
    assert.equal(normalizeBoard({ ...board(layer("Layer 1")), info }).info, undefined);
  }
});

test("a title block is cut down to what the app can show", () => {
  const rows = Array.from({ length: 30 }, () => ({ label: "L".repeat(100), value: "V".repeat(100) }));
  const info = normalizeBoard({ ...board(layer("Layer 1")), info: { visible: false, corner: "top-left", rows } }).info;
  assert.equal(info.rows.length, 9);
  assert.equal(info.rows[0].label.length, 40);
  assert.equal(info.rows[0].value.length, 40);
});
