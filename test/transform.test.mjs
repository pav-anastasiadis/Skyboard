import assert from "node:assert/strict";
import { test } from "node:test";
import { lassoCatches, pointInPolygon, scaleObject, translateObject } from "../dist/transform.js";

const square = [0, 0, 100, 0, 100, 100, 0, 100];
const stroke = (points) => ({ type: "stroke", id: "s", color: "#000", width: 4, points });
const image = { type: "image", id: "i", x: 10, y: 20, width: 40, height: 30, src: "images/i.png" };

test("point in polygon", () => {
  assert.equal(pointInPolygon(50, 50, square), true);
  assert.equal(pointInPolygon(150, 50, square), false);
  assert.equal(pointInPolygon(50, -1, square), false);
});

test("a concave loop leaves its notch outside", () => {
  const notched = [0, 0, 100, 0, 100, 100, 50, 20, 0, 100];
  assert.equal(pointInPolygon(50, 10, notched), true);
  assert.equal(pointInPolygon(50, 80, notched), false);
});

test("moving a stroke moves every point and keeps the pressure", () => {
  const moved = translateObject(stroke([1, 2, 0.3, 5, 6, 0.9]), 10, -2);
  assert.deepEqual(moved.points, [11, 0, 0.3, 15, 4, 0.9]);
});

test("moving does not change the original", () => {
  const original = stroke([1, 2, 0.5]);
  translateObject(original, 5, 5);
  assert.deepEqual(original.points, [1, 2, 0.5]);
});

test("moving a picture keeps its size", () => {
  const moved = translateObject(image, 5, 5);
  assert.deepEqual([moved.x, moved.y, moved.width, moved.height], [15, 25, 40, 30]);
});

test("resizing a stroke scales its thickness too", () => {
  const scaled = scaleObject(stroke([10, 10, 0.5, 20, 30, 0.5]), 10, 10, 2);
  assert.deepEqual(scaled.points, [10, 10, 0.5, 30, 50, 0.5]);
  assert.equal(scaled.width, 8);
});

test("resizing a picture keeps the fixed corner in place", () => {
  const scaled = scaleObject(image, 50, 50, 0.5);
  assert.deepEqual([scaled.x, scaled.y, scaled.width, scaled.height], [30, 35, 20, 15]);
  assert.equal(scaled.x + scaled.width, 50);
  assert.equal(scaled.y + scaled.height, 50);
});

test("the lasso picks up a stroke that is mostly inside", () => {
  const mostlyIn = stroke([10, 50, 0.5, 30, 50, 0.5, 60, 50, 0.5, 90, 50, 0.5, 120, 50, 0.5]);
  const mostlyOut = stroke([90, 50, 0.5, 120, 50, 0.5, 150, 50, 0.5, 180, 50, 0.5]);
  assert.equal(lassoCatches(mostlyIn, square), true);
  assert.equal(lassoCatches(mostlyOut, square), false);
});

test("the lasso picks up a picture by its centre", () => {
  assert.equal(lassoCatches(image, square), true);
  assert.equal(lassoCatches({ ...image, x: 90 }, square), false);
});
