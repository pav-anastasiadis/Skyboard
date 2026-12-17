import assert from "node:assert/strict";
import { test } from "node:test";
import { splitByRect } from "../dist/split.js";

// A sticky note covering x 100..200, y 0..100.
const note = [100, 0, 200, 100];
const split = (points) => splitByRect(points, ...note);
const xs = (piece) => piece.filter((_, i) => i % 3 === 0);

test("a line that never touches the note stays whole and off it", () => {
  const result = split([0, 50, 0.5, 50, 50, 0.5, 90, 50, 0.5]);
  assert.equal(result.inside.length, 0);
  assert.deepEqual(result.outside, [[0, 50, 0.5, 50, 50, 0.5, 90, 50, 0.5]]);
});

test("a line drawn wholly on the note belongs to the note", () => {
  const result = split([120, 20, 0.5, 150, 50, 0.5, 180, 80, 0.5]);
  assert.equal(result.outside.length, 0);
  assert.equal(result.inside.length, 1);
});

test("a line from the background onto the note is cut at the note's edge", () => {
  const result = split([40, 50, 0.5, 80, 50, 0.5, 120, 50, 0.5, 160, 50, 0.5]);
  assert.deepEqual(xs(result.outside[0]), [40, 80, 100]);
  assert.deepEqual(xs(result.inside[0]), [100, 120, 160]);
});

test("the two halves share the cut point, so the line looks unbroken", () => {
  const result = split([40, 30, 0.2, 160, 70, 0.8]);
  const end = result.outside[0].slice(-3);
  const start = result.inside[0].slice(0, 3);
  assert.deepEqual(end, start);
  assert.equal(end[0], 100);
  assert.equal(end[1], 50);
  assert.ok(Math.abs(end[2] - 0.5) < 1e-9, "pressure is carried across the cut");
});

test("a line straight across the note gives one piece on it and one each side", () => {
  const result = split([0, 50, 0.5, 300, 50, 0.5]);
  assert.equal(result.inside.length, 1);
  assert.equal(result.outside.length, 2);
  assert.deepEqual(xs(result.inside[0]), [100, 200]);
  assert.deepEqual(xs(result.outside[0]), [0, 100]);
  assert.deepEqual(xs(result.outside[1]), [200, 300]);
});

test("a line that wanders on and off the note is cut each time", () => {
  const result = split([50, 50, 0.5, 150, 50, 0.5, 250, 50, 0.5, 150, 80, 0.5, 50, 80, 0.5]);
  assert.equal(result.inside.length, 2);
  assert.equal(result.outside.length, 3);
});

test("a line that only clips a corner still leaves a piece on the note", () => {
  const result = split([90, 20, 0.5, 120, -10, 0.5]);
  assert.equal(result.inside.length, 1);
  assert.equal(result.outside.length, 2);
});

test("a dot goes to whichever side it is on", () => {
  assert.equal(split([150, 50, 0.5]).inside.length, 1);
  assert.equal(split([50, 50, 0.5]).outside.length, 1);
});

test("every piece keeps whole points and at least two of them", () => {
  const result = split([50, 50, 0.5, 150, 50, 0.5, 250, 50, 0.5, 150, 80, 0.5, 50, 80, 0.5]);
  for (const piece of [...result.inside, ...result.outside]) {
    assert.equal(piece.length % 3, 0);
    assert.ok(piece.length >= 6);
  }
});
