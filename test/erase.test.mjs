import assert from "node:assert/strict";
import { test } from "node:test";
import { distToSegmentSq, eraseCircle, hitsStroke } from "../dist/erase.js";

// A straight horizontal line from x=0 to x=100, one point every 10 units.
const line = [];
for (let x = 0; x <= 100; x += 10) line.push(x, 0, 0.5);

test("an eraser that misses leaves the stroke alone", () => {
  assert.equal(eraseCircle(line, 50, 40, 5), null);
});

test("rubbing out the middle splits a line in two", () => {
  const pieces = eraseCircle(line, 50, 0, 7);
  assert.equal(pieces.length, 2);
  const [left, right] = pieces;
  assert.equal(left[0], 0);
  assert.ok(Math.abs(left.at(-3) - 43) < 1e-9, "left piece ends where the eraser begins");
  assert.ok(Math.abs(right[0] - 57) < 1e-9, "right piece starts where the eraser ends");
  assert.equal(right.at(-3), 100);
});

test("the cut lands between points, not only on them", () => {
  // The circle sits between the points at x=40 and x=50 and contains neither.
  const pieces = eraseCircle(line, 45, 0, 2);
  assert.equal(pieces.length, 2);
  assert.ok(Math.abs(pieces[0].at(-3) - 43) < 1e-9);
  assert.ok(Math.abs(pieces[1][0] - 47) < 1e-9);
});

test("rubbing out an end shortens the line", () => {
  const pieces = eraseCircle(line, 0, 0, 15);
  assert.equal(pieces.length, 1);
  assert.ok(Math.abs(pieces[0][0] - 15) < 1e-9);
  assert.equal(pieces[0].at(-3), 100);
});

test("an eraser that covers everything leaves nothing", () => {
  assert.deepEqual(eraseCircle(line, 50, 0, 200), []);
});

test("pressure is carried across the cut", () => {
  const ramp = [0, 0, 0, 100, 0, 1];
  const pieces = eraseCircle(ramp, 50, 0, 10);
  assert.ok(Math.abs(pieces[0].at(-1) - 0.4) < 1e-9);
  assert.ok(Math.abs(pieces[1][2] - 0.6) < 1e-9);
});

test("a dot is erased only when the eraser covers it", () => {
  assert.deepEqual(eraseCircle([5, 5, 0.5], 5, 6, 3), []);
  assert.equal(eraseCircle([5, 5, 0.5], 50, 50, 3), null);
});

test("every piece keeps whole points", () => {
  for (const piece of eraseCircle(line, 33, 1, 9)) {
    assert.equal(piece.length % 3, 0);
    assert.ok(piece.length >= 6);
  }
});

test("distance to a segment", () => {
  assert.equal(distToSegmentSq(5, 3, 0, 0, 10, 0), 9);
  assert.equal(distToSegmentSq(-4, 0, 0, 0, 10, 0), 16);
});

test("the whole-stroke eraser hits a line between its points", () => {
  assert.equal(hitsStroke(line, 45, 3, 4), true);
  assert.equal(hitsStroke(line, 45, 30, 4), false);
});
