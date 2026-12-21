import assert from "node:assert/strict";
import { test } from "node:test";
import {
  lassoCatches,
  pointInPolygon,
  resizeText,
  MIN_WRAP_EMS,
  scaleObject,
  setWrapWidth,
  TEXT_SIZE_MAX,
  TEXT_SIZE_MIN,
  translateObject,
} from "../dist/transform.js";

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

const boxOf = (object) => ({ x0: object.x, y0: object.y, x1: object.x + object.width, y1: object.y + (object.height ?? 0) });
const anyBox = { x0: 0, y0: 0, x1: 0, y1: 0 };

test("the lasso picks up a stroke that is mostly inside", () => {
  const mostlyIn = stroke([10, 50, 0.5, 30, 50, 0.5, 60, 50, 0.5, 90, 50, 0.5, 120, 50, 0.5]);
  const mostlyOut = stroke([90, 50, 0.5, 120, 50, 0.5, 150, 50, 0.5, 180, 50, 0.5]);
  assert.equal(lassoCatches(mostlyIn, square, anyBox), true);
  assert.equal(lassoCatches(mostlyOut, square, anyBox), false);
});

test("the lasso picks up a picture by its centre", () => {
  const far = { ...image, x: 90 };
  assert.equal(lassoCatches(image, square, boxOf(image)), true);
  assert.equal(lassoCatches(far, square, boxOf(far)), false);
});

const note = {
  type: "note", id: "n", x: 100, y: 100, width: 200, height: 200, color: "#fff3a6",
  objects: [stroke([10, 10, 0.5, 50, 60, 0.5])],
};

test("moving a sticky note leaves its ink where it is on the note", () => {
  const moved = translateObject(note, 30, -40);
  assert.deepEqual([moved.x, moved.y], [130, 60]);
  assert.deepEqual(moved.objects[0].points, [10, 10, 0.5, 50, 60, 0.5]);
});

test("resizing a sticky note resizes its ink with it", () => {
  const scaled = scaleObject(note, 100, 100, 0.5);
  assert.deepEqual([scaled.x, scaled.y, scaled.width, scaled.height], [100, 100, 100, 100]);
  assert.deepEqual(scaled.objects[0].points, [5, 5, 0.5, 25, 30, 0.5]);
  assert.equal(scaled.objects[0].width, 2);
});

test("resizing a text box scales its wrap width and font size together", () => {
  const text = { type: "text", id: "t", x: 10, y: 10, width: 200, size: 18, color: "#000", text: "hello" };
  const scaled = scaleObject(text, 10, 10, 2);
  assert.deepEqual([scaled.x, scaled.y, scaled.width, scaled.size], [10, 10, 400, 36]);
});

const words = { type: "text", id: "t", x: 10, y: 10, width: 200, size: 20, color: "#000", text: "hello" };

test("stepping the font size keeps the box where it is and as wide as it was", () => {
  const bigger = resizeText(words, 1.5);
  assert.deepEqual([bigger.x, bigger.y, bigger.width, bigger.size], [10, 10, 200, 30]);
});

test("the font size stops at its limits", () => {
  assert.equal(resizeText(words, 1e6).size, TEXT_SIZE_MAX);
  assert.equal(resizeText(words, 1e-6).size, TEXT_SIZE_MIN);
});

test("dragging a text box's right side changes its wrap width only", () => {
  const wider = setWrapWidth(words, "right", 310);
  assert.deepEqual([wider.x, wider.y, wider.width, wider.size], [10, 10, 300, 20]);
});

test("dragging a text box's left side keeps its right side in place", () => {
  const narrower = setWrapWidth(words, "left", 110);
  assert.deepEqual([narrower.x, narrower.width], [110, 100]);
  assert.equal(narrower.x + narrower.width, words.x + words.width);
});

test("a text box cannot be made narrower than a couple of letters", () => {
  const floor = MIN_WRAP_EMS * words.size;
  assert.equal(setWrapWidth(words, "right", -500).width, floor);
  const fromLeft = setWrapWidth(words, "left", 5000);
  assert.deepEqual([fromLeft.x, fromLeft.width], [210 - floor, floor]);
});
