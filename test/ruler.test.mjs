import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contains,
  edgesOf,
  findSnap,
  handlesOf,
  pickStep,
  positionOnEdge,
  rotateAbout,
  SHORT_LENGTH,
  shownAngle,
  sizes,
  snapToEdge,
  toCanvas,
  toLocal,
  UNITS_PER_CM,
} from "../dist/ruler-geometry.js";

const near = (a, b, slack = 1e-6) => Math.abs(a - b) < slack;
const DEG = Math.PI / 180;
const level = (kind) => ({ kind, x: 500, y: 300, angle: 0 });

test("a centimetre is 96 / 2.54 canvas units", () => {
  assert.ok(near(UNITS_PER_CM, 37.7952755, 1e-6));
  assert.ok(near(SHORT_LENGTH / UNITS_PER_CM, 15));
});

test("the ruler's own axes turn with it", () => {
  const ruler = { kind: "long", x: 100, y: 100, angle: 90 * DEG };
  const [u, v] = toLocal(ruler, 100, 150);
  assert.ok(near(u, 50) && near(v, 0), "straight down the screen is along a ruler turned 90°");
  const [x, y] = toCanvas(ruler, 50, 0);
  assert.ok(near(x, 100) && near(y, 150));
});

test("the body keeps a usable width on screen at any zoom", () => {
  assert.ok(near(sizes(1).thickness, 80));
  assert.ok(near(sizes(0.1).thickness * 0.1, 56), "not a hairline when zoomed out");
  assert.ok(near(sizes(8).thickness * 8, 110), "not screen-filling when zoomed in");
});

test("the long ruler has no ends and the short one does", () => {
  const half = sizes(1).thickness / 2;
  assert.equal(contains(level("long"), 99999, 300 + half - 1, 1), true);
  assert.equal(contains(level("long"), 500, 300 + half + 1, 1), false);
  assert.equal(contains(level("short"), 500 + SHORT_LENGTH / 2 - 1, 300, 1), true);
  assert.equal(contains(level("short"), 500 + SHORT_LENGTH / 2 + 1, 300, 1), false);
});

test("the protractor is the half circle above its base line", () => {
  const radius = sizes(1).radius;
  assert.equal(contains(level("protractor"), 500, 300 - radius + 1, 1), true);
  assert.equal(contains(level("protractor"), 500, 300 + 5, 1), false);
  assert.equal(contains(level("protractor"), 500 + radius, 300 - radius, 1), false);
});

test("the pen snaps to the nearer edge of a ruler it starts on", () => {
  const half = sizes(1).thickness / 2;
  const top = findSnap([level("long")], 620, 300 - 10, 1, 16);
  const bottom = findSnap([level("long")], 620, 300 + 10, 1, 16);
  assert.equal(top.v, -half);
  assert.equal(bottom.v, half);
  assert.deepEqual(snapToEdge(top, 620, 290), [620, 300 - half]);
});

test("the pen snaps from just outside an edge, and not from further away", () => {
  const half = sizes(1).thickness / 2;
  assert.notEqual(findSnap([level("long")], 620, 300 - half - 10, 1, 16), null);
  assert.equal(findSnap([level("long")], 620, 300 - half - 30, 1, 16), null);
  assert.equal(findSnap([], 620, 300, 1, 16), null);
});

test("a line along the short ruler stops at its ends", () => {
  const [top] = edgesOf(level("short"), 1);
  const [x] = snapToEdge(top, 5000, 200);
  assert.ok(near(x, 500 + SHORT_LENGTH / 2));
  const length = positionOnEdge(top, 5000, 200) - positionOnEdge(top, -5000, 200);
  assert.ok(near(length / UNITS_PER_CM, 15), "end to end is exactly 15 cm");
});

test("a line drawn along a ruler measures the same at any zoom", () => {
  for (const zoom of [0.25, 1, 4]) {
    const [edge] = edgesOf(level("long"), zoom);
    const length = positionOnEdge(edge, 500 + 5 * UNITS_PER_CM, 0) - positionOnEdge(edge, 500, 0);
    assert.ok(near(length / UNITS_PER_CM, 5));
  }
});

test("a turned ruler gives a line at its angle", () => {
  const ruler = { kind: "long", x: 0, y: 0, angle: -30 * DEG };
  const [edge] = edgesOf(ruler, 1);
  const [x0, y0] = snapToEdge(edge, 0, 0);
  const [x1, y1] = snapToEdge(edge, 300, -100);
  assert.ok(near(Math.atan2(y1 - y0, x1 - x0), -30 * DEG));
  assert.equal(shownAngle(ruler), 30);
});

test("the pen follows the protractor's curve and reads degrees anticlockwise from the right", () => {
  const protractor = level("protractor");
  const radius = sizes(1).radius;
  const [arc] = edgesOf(protractor, 1);
  assert.equal(arc.type, "arc");
  for (const degrees of [0, 30, 90, 145, 180]) {
    const x = 500 + Math.cos(degrees * DEG) * (radius + 9);
    const y = 300 - Math.sin(degrees * DEG) * (radius + 9);
    assert.ok(near(positionOnEdge(arc, x, y), degrees, 1e-6));
    const [sx, sy] = snapToEdge(arc, x, y);
    assert.ok(near(Math.hypot(sx - 500, sy - 300), radius));
  }
});

test("the curve stops at the base line", () => {
  const [arc] = edgesOf(level("protractor"), 1);
  assert.equal(positionOnEdge(arc, 900, 400), 0);
  assert.equal(positionOnEdge(arc, 100, 400), 180);
});

test("inside the protractor the pen goes to whichever of the curve and the base is nearer", () => {
  const radius = sizes(1).radius;
  assert.equal(findSnap([level("protractor")], 500, 300 - 20, 1, 16).type, "line");
  assert.equal(findSnap([level("protractor")], 500, 300 - radius + 20, 1, 16).type, "arc");
});

test("turning keeps the pivot where it is", () => {
  const ruler = { kind: "short", x: 200, y: 100, angle: 0 };
  rotateAbout(ruler, 100, 100, 90 * DEG);
  assert.ok(near(ruler.x, 100) && near(ruler.y, 200));
  assert.equal(ruler.angle, 90 * DEG);
  const [u, v] = toLocal(ruler, 100, 100);
  assert.ok(near(u, -100) && near(v, 0), "the pivot is still the same place on the ruler");
});

test("angles are shown anticlockwise from level", () => {
  assert.equal(shownAngle({ kind: "long", x: 0, y: 0, angle: 0 }), 0);
  assert.equal(shownAngle({ kind: "long", x: 0, y: 0, angle: -45 * DEG }), 45);
  assert.equal(shownAngle({ kind: "long", x: 0, y: 0, angle: 45 * DEG }), 135);
  assert.equal(shownAngle({ kind: "long", x: 0, y: 0, angle: 180 * DEG }), 0, "a ruler reads the same either way round");
  assert.equal(shownAngle({ kind: "protractor", x: 0, y: 0, angle: 90 * DEG }), 270);
});

test("the long ruler's handles follow the middle of the screen", () => {
  const handles = handlesOf(level("long"), 1, 2000, 900);
  assert.deepEqual(handles.grip, [2000, 300]);
  assert.deepEqual(handles.pivot, handles.grip);
  assert.ok(near(handles.turn[0], 2096) && near(handles.turn[1], 300));
});

test("marks get sparser as the view zooms out", () => {
  const steps = [0.1, 0.5, 1, 5, 10];
  assert.equal(pickStep(steps, UNITS_PER_CM * 1, 3.5), 0.1, "millimetres at 100%");
  assert.equal(pickStep(steps, UNITS_PER_CM * 0.5, 3.5), 0.5);
  assert.equal(pickStep(steps, UNITS_PER_CM * 0.1, 3.5), 1);
  assert.equal(pickStep(steps, 0.001, 3.5), 10, "the coarsest step when nothing fits");
});
