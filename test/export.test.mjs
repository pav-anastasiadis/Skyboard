import assert from "node:assert/strict";
import { test } from "node:test";
import { boardToSvg } from "../dist/export.js";

const layer = (objects, extra = {}) => ({ id: "l", name: "Layer 1", visible: true, locked: false, objects, ...extra });
const board = (...layers) => ({ format: "whiteboard-board", version: 4, layers });
const line = { type: "stroke", id: "s", color: "#1f5fd6", width: 4, points: [100, 100, 0.5, 200, 100, 0.5, 300, 150, 0.5] };

test("an empty board has nothing to export", () => {
  assert.equal(boardToSvg(board(layer([])), new Map()), null);
});

test("the drawing is sized to what is on the board, with a margin", () => {
  const svg = boardToSvg(board(layer([line])), new Map());
  // The line spans x 100..300 and y 100..150, is 4 thick at this pressure (up to 6.6), plus 24 all round.
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="254.6" height="104.6" viewBox="72.7 72.7 254.6 104.6">/);
  assert.ok(svg.endsWith("</svg>"));
});

test("a stroke becomes the same curve the canvas draws", () => {
  const svg = boardToSvg(board(layer([line])), new Map());
  assert.ok(svg.includes('<path d="M100 100Q200 100 250 125L300 150" stroke-width="4"/>'));
  assert.ok(svg.includes('stroke="#1f5fd6"'));
});

test("a change in pressure starts a new path with its own width", () => {
  const pressed = { ...line, points: [0, 0, 0.5, 10, 0, 0.5, 20, 0, 1, 30, 0, 1] };
  const svg = boardToSvg(board(layer([pressed])), new Map());
  assert.equal(svg.match(/<path /g).length, 2);
  assert.ok(svg.includes('stroke-width="4"') && svg.includes('stroke-width="6.6"'));
});

test("a dot becomes a circle", () => {
  const svg = boardToSvg(board(layer([{ ...line, points: [50, 60, 0.5] }])), new Map());
  assert.ok(svg.includes('<circle cx="50" cy="60" r="2" fill="#1f5fd6"/>'));
});

test("a highlighter stroke is one even, see-through line that tints what is under it", () => {
  const svg = boardToSvg(board(layer([{ ...line, color: "#ffe14d", width: 20, highlight: true }])), new Map());
  assert.equal(svg.match(/<path /g).length, 1);
  assert.ok(svg.includes('stroke-width="20"'));
  assert.ok(svg.includes("mix-blend-mode:multiply"));
});

test("hidden layers are left out", () => {
  const svg = boardToSvg(board(layer([line]), layer([{ ...line, color: "#d62839" }], { visible: false })), new Map());
  assert.ok(!svg.includes("#d62839"));
});

test("pictures go inside the file, and a missing one leaves a grey box", () => {
  const image = { type: "image", id: "i", x: 0, y: 0, width: 40, height: 30, src: "images/i.png" };
  const withPicture = boardToSvg(board(layer([image])), new Map([["images/i.png", "data:image/png;base64,AAAA"]]));
  assert.ok(withPicture.includes('<image x="0" y="0" width="40" height="30" preserveAspectRatio="none" href="data:image/png;base64,AAAA"/>'));
  assert.ok(boardToSvg(board(layer([image])), new Map()).includes('fill="#eceef1"'));
});

test("a sticky note is drawn after the rest of its layer, and keeps what is on it inside its edge", () => {
  const note = { type: "note", id: "n", x: 400, y: 50, width: 200, height: 200, color: "#fff3a6", objects: [{ ...line, id: "s2", color: "#d62839" }] };
  const svg = boardToSvg(board(layer([note, line])), new Map());
  assert.ok(svg.indexOf("#1f5fd6") < svg.indexOf("#fff3a6"), "the note comes after the layer's ink");
  assert.ok(svg.includes('<clipPath id="note-0"><rect width="200" height="200"/></clipPath>'));
  assert.ok(svg.includes('<g transform="translate(400 50)">'));
  assert.ok(svg.includes('<g clip-path="url(#note-0)"><g fill="none" stroke="#d62839"'));
});

test("names that could break the file are escaped", () => {
  const svg = boardToSvg(board(layer([line], { name: 'A & "B" <c>' })), new Map());
  assert.ok(svg.includes('data-layer="A &amp; &quot;B&quot; &lt;c&gt;"'));
});

// ---- Blueprint mode ----

const ink = { ...line, color: "#1b1f23" };
const blueprint = (objects, info) => ({ ...board(layer(objects, { name: "Blue Print" })), info });
const titleBlock = (corner) => ({
  visible: true,
  corner,
  rows: [
    { label: "Title", value: "Shed <1>" },
    { label: "Scale", value: "1 : 50" },
    { label: "Rev", value: "A" },
  ],
});

test("a blueprint exports on blue paper with its black ink shown white", () => {
  const svg = boardToSvg(blueprint([ink, { ...line, id: "r", color: "#d62839" }]), new Map());
  assert.ok(svg.includes('fill="#1f4e8c"'));
  assert.ok(svg.includes('stroke="#ffffff"'));
  assert.ok(svg.includes('stroke="#d62839"'));
  assert.ok(!svg.includes("#1b1f23"));
});

test("ink on a sticky note stays dark on a blueprint", () => {
  const note = { type: "note", id: "n", x: 0, y: 0, width: 200, height: 200, color: "#fff3a6", objects: [ink] };
  const svg = boardToSvg(blueprint([note]), new Map());
  assert.ok(svg.includes('stroke="#1b1f23"'));
});

test("a hidden blueprint layer leaves the export on plain paper", () => {
  const hidden = board(layer([ink]), layer([], { id: "b", name: "Blueprint", visible: false }));
  const svg = boardToSvg({ ...hidden, info: titleBlock("top-left") }, new Map());
  assert.ok(svg.includes('fill="#fdfdfb"'));
  assert.ok(svg.includes('stroke="#1b1f23"'));
  assert.ok(!svg.includes("data-info"));
});

test("the title block sits in its corner, in a strip of its own under the drawing", () => {
  const wide = { ...ink, points: [100, 100, 0.5, 200, 100, 0.5, 500, 150, 0.5] };
  const svg = boardToSvg(blueprint([wide], titleBlock("bottom-right")), new Map());
  // The drawing ends at x 503.3 and y 153.3. The block is 240 wide: two lines of 40, after a margin of 24.
  assert.ok(svg.includes('<g data-info="title-block" transform="translate(263.3 177.3)"'));
  assert.match(svg, /viewBox="72.7 72.7 454.6 208.6"/);
  assert.ok(svg.includes("Shed &lt;1&gt;"));
});

test("a title block on top goes above the drawing, and a narrow drawing is widened to fit it", () => {
  const dot = { ...ink, points: [0, 0, 0.5] };
  const svg = boardToSvg(blueprint([dot], titleBlock("top-left")), new Map());
  // The dot's box is -3.3..3.3. The block is 80 high, a margin of 24 above it.
  assert.ok(svg.includes('transform="translate(-3.3 -107.3)"'));
  assert.match(svg, /width="288" height="158.6"/);
});

test("a title block that is switched off is left out", () => {
  const svg = boardToSvg(blueprint([ink], { ...titleBlock("top-left"), visible: false }), new Map());
  assert.ok(!svg.includes("data-info"));
});
