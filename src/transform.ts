// Moving and resizing objects, and deciding what a lasso has caught.
// Pure functions: objects are never changed in place, a new one is returned.

import type { BoardObject, NoteChild, Stroke, TextObject } from "./types.js";

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export function translateObject(object: BoardObject, dx: number, dy: number): BoardObject {
  if (object.type !== "stroke") {
    // A sticky note's ink is measured from the note's corner, so it comes along by itself.
    return { ...object, x: object.x + dx, y: object.y + dy };
  }
  const points = object.points.slice();
  for (let i = 0; i < points.length; i += 3) {
    points[i] = round(points[i] + dx);
    points[i + 1] = round(points[i + 1] + dy);
  }
  return { ...object, points };
}

function scaleStroke(stroke: Stroke, ax: number, ay: number, factor: number): Stroke {
  const points = stroke.points.slice();
  for (let i = 0; i < points.length; i += 3) {
    points[i] = round(ax + (points[i] - ax) * factor);
    points[i + 1] = round(ay + (points[i + 1] - ay) * factor);
  }
  return { ...stroke, width: stroke.width * factor, points };
}

/** Scale an object by `factor` about the fixed point (ax, ay). Line thickness and text size scale with it. */
export function scaleObject(object: BoardObject, ax: number, ay: number, factor: number): BoardObject {
  if (object.type === "stroke") return scaleStroke(object, ax, ay, factor);
  const x = ax + (object.x - ax) * factor;
  const y = ay + (object.y - ay) * factor;
  const width = object.width * factor;
  switch (object.type) {
    case "image":
      return { ...object, x, y, width, height: object.height * factor };
    case "text":
      return { ...object, x, y, width, size: object.size * factor };
    case "note":
      return {
        ...object,
        x,
        y,
        width,
        height: object.height * factor,
        // Everything on the note is measured from its corner, so it scales about that corner.
        objects: object.objects.map((child) => scaleObject(child, 0, 0, factor) as NoteChild),
      };
  }
}

/** The smallest and largest font size a step can reach, in canvas units. */
export const TEXT_SIZE_MIN = 2;
export const TEXT_SIZE_MAX = 2000;

/** Change a text box's font size by `factor`. Its corner and wrap width stay, so the text reflows. */
export function resizeText(text: TextObject, factor: number): TextObject {
  const size = Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, text.size * factor));
  return { ...text, size };
}

/** Which side of a text box is being dragged. */
export type WrapSide = "left" | "right";

/** The narrowest a text box can be dragged, in font sizes. */
export const MIN_WRAP_EMS = 2;

/**
 * Move one side of a text box to `edgeX`. The other side stays where it is
 * and the font size is kept, so the text reflows to the new width.
 */
export function setWrapWidth(text: TextObject, side: WrapSide, edgeX: number): TextObject {
  const floor = MIN_WRAP_EMS * text.size;
  if (side === "right") {
    return { ...text, width: Math.max(floor, edgeX - text.x) };
  }

  const right = text.x + text.width;
  const width = Math.max(floor, right - edgeX);
  return { ...text, x: right - width, width };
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
 * it is inside the loop, so a loop drawn a little carelessly still works.
 * Anything else is caught when the centre of its box is inside. `box` is the
 * object's bounding box; the caller knows it because a text box has to be
 * measured.
 */
export function lassoCatches(
  object: BoardObject,
  polygon: number[],
  box: { x0: number; y0: number; x1: number; y1: number },
): boolean {
  if (polygon.length < 6) return false;
  if (object.type !== "stroke") {
    return pointInPolygon((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, polygon);
  }
  const points = object.points;
  const total = points.length / 3;
  let inside = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (pointInPolygon(points[i], points[i + 1], polygon)) inside += 1;
  }
  return inside / total >= LASSO_SHARE;
}
