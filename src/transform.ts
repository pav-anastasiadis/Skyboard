// Moving and resizing objects, and deciding what a lasso has caught.
// Pure functions: objects are never changed in place, a new one is returned.

import type { BoardObject } from "./types.js";

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function translateObject(object: BoardObject, dx: number, dy: number): BoardObject {
  if (object.type === "image") return { ...object, x: object.x + dx, y: object.y + dy };
  const points = object.points.slice();
  for (let i = 0; i < points.length; i += 3) {
    points[i] = round(points[i] + dx);
    points[i + 1] = round(points[i + 1] + dy);
  }
  return { ...object, points };
}

/** Scale an object by `factor` about the fixed point (ax, ay). A stroke's thickness scales with it. */
export function scaleObject(object: BoardObject, ax: number, ay: number, factor: number): BoardObject {
  if (object.type === "image") {
    return {
      ...object,
      x: ax + (object.x - ax) * factor,
      y: ay + (object.y - ay) * factor,
      width: object.width * factor,
      height: object.height * factor,
    };
  }
  const points = object.points.slice();
  for (let i = 0; i < points.length; i += 3) {
    points[i] = round(ax + (points[i] - ax) * factor);
    points[i + 1] = round(ay + (points[i + 1] - ay) * factor);
  }
  return { ...object, width: object.width * factor, points };
}

/** `polygon` is flat: x, y, x, y, ... and is treated as closed. */
export function pointInPolygon(x: number, y: number, polygon: number[]): boolean {
  let inside = false;
  const n = polygon.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i * 2];
    const yi = polygon[i * 2 + 1];
    const xj = polygon[j * 2];
    const yj = polygon[j * 2 + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** How much of a stroke the lasso must surround to pick it up. */
export const LASSO_SHARE = 0.6;

/**
 * True when the lasso has caught the object. A stroke is caught when most of
 * it is inside the loop, so a loop drawn a little carelessly still works. A
 * picture is caught when its centre is inside.
 */
export function lassoCatches(object: BoardObject, polygon: number[]): boolean {
  if (polygon.length < 6) return false;
  if (object.type === "image") {
    return pointInPolygon(object.x + object.width / 2, object.y + object.height / 2, polygon);
  }
  const points = object.points;
  const total = points.length / 3;
  let inside = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (pointInPolygon(points[i], points[i + 1], polygon)) inside += 1;
  }
  return inside / total >= LASSO_SHARE;
}
