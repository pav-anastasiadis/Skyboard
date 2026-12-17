import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeBoard, packBoard, unpackBoard } from "../dist/store.js";
import { crc32, isZip, readZip, writeZip } from "../dist/zip.js";

const text = (value) => new TextEncoder().encode(value);

test("crc32 matches the standard check value", () => {
  assert.equal(crc32(text("123456789")), 0xcbf43926);
});

test("a zip reads back what was written, stored and deflated", async () => {
  const long = text("whiteboard ".repeat(500));
  const raw = new Uint8Array([0, 1, 2, 250, 251, 252]);
  const zip = await writeZip([
    { name: "board.json", data: long, compress: true },
    { name: "images/a.png", data: raw },
  ]);
  assert.equal(isZip(zip), true);
  assert.ok(zip.length < long.length, "the text was compressed");
  const files = await readZip(zip);
  assert.deepEqual([...files.keys()], ["board.json", "images/a.png"]);
  assert.deepEqual(files.get("board.json"), long);
  assert.deepEqual(files.get("images/a.png"), raw);
});

const board = {
  format: "whiteboard-board",
  version: 4,
  layers: [
    {
      id: "l1",
      name: "Diagram",
      visible: true,
      locked: true,
      objects: [{ type: "image", id: "i1", x: 0, y: 0, width: 20, height: 10, src: "images/i1.png" }],
    },
    {
      id: "l2",
      name: "Notes",
      visible: true,
      locked: false,
      objects: [
        { type: "stroke", id: "s1", color: "#1f5fd6", width: 3, points: [1, 2, 0.5, 3, 4, 0.6] },
        { type: "text", id: "t1", x: 5, y: 6, width: 200, size: 18, color: "#1b1f23", text: "pasted\ntext" },
        {
          type: "note", id: "n1", x: 50, y: 60, width: 220, height: 220, color: "#fff3a6",
          objects: [
            { type: "stroke", id: "s2", color: "#d62839", width: 3, points: [10, 10, 0.5, 20, 30, 0.5] },
            { type: "stroke", id: "s3", color: "#ffe14d", width: 20, points: [10, 50, 0.5, 90, 50, 0.5], highlight: true },
            { type: "text", id: "t2", x: 8, y: 80, width: 120, size: 18, color: "#1b1f23", text: "on the note" },
            { type: "image", id: "i2", x: 100, y: 100, width: 40, height: 30, src: "images/i2.png" },
          ],
        },
      ],
    },
  ],
};

test("a board and its pictures survive a round trip through a bundle", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  const pictures = new Map([
    ["images/i1.png", new Blob([bytes], { type: "image/png" })],
    ["images/i2.png", new Blob([bytes], { type: "image/png" })],
    ["images/unused.png", new Blob([bytes], { type: "image/png" })],
  ]);
  const opened = await unpackBoard(await packBoard(board, pictures));
  assert.deepEqual(opened.board, board);
  assert.deepEqual(
    [...opened.pictures.keys()],
    ["images/i1.png", "images/i2.png"],
    "pictures on the board and on its notes are saved, and unused ones are not",
  );
  const picture = opened.pictures.get("images/i1.png");
  assert.equal(picture.type, "image/png");
  assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), bytes);
});

test("a plain JSON board from the first version still opens", async () => {
  const old = {
    format: "whiteboard-board",
    version: 1,
    layers: [{ id: "l1", name: "Layer 1", objects: [{ type: "stroke", id: "s", color: "#000", width: 3, points: [0, 0, 0.5] }] }],
  };
  const opened = await unpackBoard(text(JSON.stringify(old)));
  assert.equal(opened.board.version, 4);
  assert.equal(opened.board.layers[0].visible, true);
  assert.equal(opened.board.layers[0].locked, false);
  assert.equal(opened.pictures.size, 0);
});

test("files that are not boards are refused with a clear message", async () => {
  assert.throws(() => normalizeBoard({ format: "something-else" }), /not a whiteboard board/);
  assert.throws(() => normalizeBoard({ ...board, version: 99 }), /newer version/);
  await assert.rejects(unpackBoard(text("hello")), /not a whiteboard board/);
  assert.throws(
    () => normalizeBoard({ ...board, layers: [{ id: "l", name: "L", objects: [{ type: "stroke", id: "s", color: "#000", width: 3, points: [1, 2] }] }] }),
    /damaged stroke/,
  );
});

test("a sticky note cannot hold another sticky note", () => {
  const inner = { type: "note", id: "n2", x: 0, y: 0, width: 5, height: 5, color: "#fff", objects: [] };
  const bad = {
    ...board,
    layers: [{ id: "l", name: "L", objects: [{ type: "note", id: "n", x: 0, y: 0, width: 9, height: 9, color: "#fff", objects: [inner] }] }],
  };
  assert.throws(() => normalizeBoard(bad), /damaged sticky note/);
});
