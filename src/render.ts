import { inkFor, paperFor, themeOf } from "./blueprint.js";
import type { Theme } from "./blueprint.js";
import type { Board, BoardObject, ImageObject, NoteObject, Stroke, TextObject } from "./types.js";
import type { View } from "./view.js";

export const PAPER = "#fdfdfb";
const GRID_DOT = "#d3d6dc";
const GRID_SPACING = 32;
const BLUEPRINT_LINE = "rgba(255, 255, 255, 0.14)";
const BLUEPRINT_MAIN_LINE = "rgba(255, 255, 255, 0.38)";
/** On a blueprint every fifth grid line is a main line. */
const MAIN_LINE_EVERY = 5;

/** Looks up the decoded picture for an image object's `src`, if it has loaded. */
export type PictureSource = (src: string) => CanvasImageSource | undefined;

/** Line width for a pen thickness at a given pressure. Pressure 0.5 gives the pen's own thickness. */
export function widthAt(base: number, pressure: number): number {
  return base * (0.35 + 1.3 * pressure);
}

/** The widest a stroke of this thickness can get, at full pressure. */
export function maxWidth(base: number): number {
  return widthAt(base, 1);
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const TEXT_FONT = '"Segoe UI", system-ui, -apple-system, sans-serif';
const LINE_HEIGHT = 1.35;

interface TextLayout {
  lines: string[];
  height: number;
}

const layouts = new WeakMap<TextObject, TextLayout>();
let measurer: CanvasRenderingContext2D | null = null;

/** Break a text box into lines that fit its width. Words longer than a line are broken too. */
export function layoutText(text: TextObject): TextLayout {
  let layout = layouts.get(text);
  if (layout) return layout;
  measurer ??= document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  // Measure at a fixed size and scale, so wrapping is the same at any text size.
  const base = 100;
  measurer.font = `${base}px ${TEXT_FONT}`;
  const limit = (text.width / text.size) * base;
  const fits = (value: string): boolean => (measurer as CanvasRenderingContext2D).measureText(value).width <= limit;

  const lines: string[] = [];
  for (const paragraph of text.text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(/(\s+)/)) {
      if (fits(line + word)) {
        line += word;
        continue;
      }
      if (line.trim() !== "") lines.push(line.trimEnd());
      line = word.trim() === "" ? "" : word;
      while (line !== "" && !fits(line)) {
        let count = line.length - 1;
        while (count > 1 && !fits(line.slice(0, count))) count -= 1;
        lines.push(line.slice(0, count));
        line = line.slice(count);
      }
    }
    lines.push(line.trimEnd());
  }
  layout = { lines, height: lines.length * text.size * LINE_HEIGHT };
  layouts.set(text, layout);
  return layout;
}

/** The width of one line of text at a font size, in the same units as the size. */
export function measureLine(line: string, size: number): number {
  measurer ??= document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
  measurer.font = `100px ${TEXT_FONT}`;
  return (measurer.measureText(line).width / 100) * size;
}

const boxes = new WeakMap<BoardObject, Box>();

/** Bounding box of an object. A stroke's box is padded by its widest line. Objects are never mutated, so it is cached. */
export function bounds(object: BoardObject): Box {
  let box = boxes.get(object);
  if (box) return box;
  if (object.type === "image" || object.type === "note") {
    box = { x0: object.x, y0: object.y, x1: object.x + object.width, y1: object.y + object.height };
  } else if (object.type === "text") {
    box = { x0: object.x, y0: object.y, x1: object.x + object.width, y1: object.y + layoutText(object).height };
  } else {
    const p = object.points;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < x0) x0 = p[i];
      if (p[i] > x1) x1 = p[i];
      if (p[i + 1] < y0) y0 = p[i + 1];
      if (p[i + 1] > y1) y1 = p[i + 1];
    }
    const pad = maxWidth(object.width) / 2;
    box = { x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad };
  }
  boxes.set(object, box);
  return box;
}

/** The box around several objects, or null when there are none. */
export function boundsOfAll(objects: Iterable<BoardObject>): Box | null {
  let all: Box | null = null;
  for (const object of objects) {
    const box = bounds(object);
    if (!all) all = { ...box };
    else {
      all.x0 = Math.min(all.x0, box.x0);
      all.y0 = Math.min(all.y0, box.y0);
      all.x1 = Math.max(all.x1, box.x1);
      all.y1 = Math.max(all.y1, box.y1);
    }
  }
  return all;
}

/**
 * Draw one stroke in canvas units. The line runs through the midpoints of
 * consecutive points with each point as a curve control, which keeps
 * handwriting smooth, and its width follows the pressure at each point.
 */
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, theme: Theme): void {
  const p = stroke.points;
  const n = p.length / 3;
  if (n === 0) return;
  const color = inkFor(stroke.color, theme);

  if (stroke.highlight) {
    drawHighlight(ctx, stroke);
    return;
  }

  if (n === 1) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], widthAt(stroke.width, p[2]) / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  ctx.strokeStyle = color;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  let penX = p[0];
  let penY = p[1];
  let pathWidth = widthAt(stroke.width, p[2]);
  ctx.lineWidth = pathWidth;
  ctx.beginPath();
  ctx.moveTo(penX, penY);

  for (let i = 1; i < n; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const w = widthAt(stroke.width, p[i * 3 + 2]);
    if (Math.abs(w - pathWidth) > 0.02) {
      // Canvas lines have one width each, so start a new one where the pressure changes.
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(penX, penY);
      pathWidth = w;
      ctx.lineWidth = w;
    }
    if (i === n - 1) {
      ctx.lineTo(x, y);
      penX = x;
      penY = y;
    } else {
      const mx = (x + p[i * 3 + 3]) / 2;
      const my = (y + p[i * 3 + 4]) / 2;
      ctx.quadraticCurveTo(x, y, mx, my);
      penX = mx;
      penY = my;
    }
  }
  ctx.stroke();
}

export const HIGHLIGHT_OPACITY = 0.55;

/**
 * A highlighter stroke is one even line, drawn in one go so it does not
 * darken where it crosses itself. "Multiply" tints what is under it, the way
 * a real highlighter does, so the writing stays as dark as it was.
 */
function drawHighlight(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  const p = stroke.points;
  const n = p.length / 3;
  ctx.save();
  ctx.globalAlpha = HIGHLIGHT_OPACITY;
  ctx.globalCompositeOperation = "multiply";
  if (n === 1) {
    ctx.fillStyle = stroke.color;
    ctx.beginPath();
    ctx.arc(p[0], p[1], stroke.width / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = stroke.color;
    ctx.lineWidth = stroke.width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p[0], p[1]);
    for (let i = 1; i < n - 1; i++) {
      ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], (p[i * 3] + p[i * 3 + 3]) / 2, (p[i * 3 + 1] + p[i * 3 + 4]) / 2);
    }
    ctx.lineTo(p[n * 3 - 3], p[n * 3 - 2]);
    ctx.stroke();
  }
  ctx.restore();
}

function drawImage(ctx: CanvasRenderingContext2D, image: ImageObject, pictures: PictureSource): void {
  const picture = pictures(image.src);
  if (picture) {
    ctx.drawImage(picture, image.x, image.y, image.width, image.height);
    return;
  }
  // The picture is still loading, or its file is missing from the bundle.
  ctx.fillStyle = "#eceef1";
  ctx.fillRect(image.x, image.y, image.width, image.height);
  ctx.strokeStyle = "#c3c8d0";
  ctx.lineWidth = 1;
  ctx.strokeRect(image.x, image.y, image.width, image.height);
}

function drawText(ctx: CanvasRenderingContext2D, text: TextObject, theme: Theme): void {
  const { lines } = layoutText(text);
  ctx.font = `${text.size}px ${TEXT_FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = inkFor(text.color, theme);
  const step = text.size * LINE_HEIGHT;
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], text.x, text.y + step * (i + 0.5));
}

function drawNote(ctx: CanvasRenderingContext2D, note: NoteObject, pictures: PictureSource): void {
  // A soft shadow lifts the note off the layer under it.
  const lift = Math.min(note.width, note.height) * 0.02;
  ctx.fillStyle = "rgba(27, 31, 35, 0.16)";
  ctx.fillRect(note.x + lift * 0.6, note.y + lift * 1.4, note.width, note.height);
  ctx.fillStyle = note.color;
  ctx.fillRect(note.x, note.y, note.width, note.height);

  // What is on the note is measured from its corner and never spills over its edge.
  ctx.save();
  ctx.beginPath();
  ctx.rect(note.x, note.y, note.width, note.height);
  ctx.clip();
  ctx.translate(note.x, note.y);
  // A note keeps its own paper on a blueprint, so its ink stays as it is.
  for (const child of note.objects) drawObject(ctx, child, pictures, "paper");
  ctx.restore();
}

export function drawObject(
  ctx: CanvasRenderingContext2D,
  object: BoardObject,
  pictures: PictureSource,
  theme: Theme,
): void {
  switch (object.type) {
    case "stroke":
      drawStroke(ctx, object, theme);
      break;
    case "image":
      drawImage(ctx, object, pictures);
      break;
    case "text":
      drawText(ctx, object, theme);
      break;
    case "note":
      drawNote(ctx, object, pictures);
      break;
  }
}

/** The order a layer's objects are drawn in: sticky notes go on top of everything else on the layer. */
export function drawOrder(objects: BoardObject[]): BoardObject[] {
  if (!objects.some((object) => object.type === "note")) return objects;
  return [...objects.filter((object) => object.type !== "note"), ...objects.filter((object) => object.type === "note")];
}

/** Point the context at the canvas through the view, for a display with `dpr` device pixels per pixel. */
export function applyView(ctx: CanvasRenderingContext2D, view: View, dpr: number): void {
  const s = view.zoom * dpr;
  ctx.setTransform(s, 0, 0, s, -view.x * s, -view.y * s);
}

/** A blueprint's grid: thin white lines, with every fifth one stronger. */
function drawGridLines(
  ctx: CanvasRenderingContext2D,
  view: View,
  width: number,
  height: number,
  spacing: number,
): void {
  const firstColumn = Math.floor(view.x / spacing);
  const firstRow = Math.floor(view.y / spacing);
  const endX = view.x + width / view.zoom;
  const endY = view.y + height / view.zoom;
  const styleOf = (index: number): string => (index % MAIN_LINE_EVERY === 0 ? BLUEPRINT_MAIN_LINE : BLUEPRINT_LINE);

  for (let column = firstColumn; column * spacing <= endX; column++) {
    // Half a pixel in, so a one pixel line fills one row of pixels and stays crisp.
    const sx = Math.round((column * spacing - view.x) * view.zoom) + 0.5;
    ctx.fillStyle = styleOf(column);
    ctx.fillRect(sx - 0.5, 0, 1, height);
  }

  for (let row = firstRow; row * spacing <= endY; row++) {
    const sy = Math.round((row * spacing - view.y) * view.zoom) + 0.5;
    ctx.fillStyle = styleOf(row);
    ctx.fillRect(0, sy - 0.5, width, 1);
  }
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  view: View,
  width: number,
  height: number,
  dpr: number,
  theme: Theme,
): void {
  // Keep dots at least 20 screen pixels apart however far out the view is zoomed.
  let spacing = GRID_SPACING;
  while (spacing * view.zoom < 20) spacing *= 2;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  if (theme === "blueprint") {
    drawGridLines(ctx, view, width, height, spacing);
    return;
  }

  ctx.fillStyle = GRID_DOT;
  const size = 1.5;
  const startX = Math.floor(view.x / spacing) * spacing;
  const startY = Math.floor(view.y / spacing) * spacing;
  const endX = view.x + width / view.zoom;
  const endY = view.y + height / view.zoom;
  for (let cx = startX; cx <= endX; cx += spacing) {
    const sx = (cx - view.x) * view.zoom;
    for (let cy = startY; cy <= endY; cy += spacing) {
      const sy = (cy - view.y) * view.zoom;
      ctx.fillRect(sx - size / 2, sy - size / 2, size, size);
    }
  }
}

/** Redraw everything that is on screen, bottom layer first. `width` and `height` are in CSS pixels. */
export function renderBoard(
  ctx: CanvasRenderingContext2D,
  board: Board,
  view: View,
  width: number,
  height: number,
  dpr: number,
  pictures: PictureSource,
): void {
  const theme = themeOf(board);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = paperFor(theme, PAPER);
  ctx.fillRect(0, 0, width * dpr, height * dpr);
  drawGrid(ctx, view, width, height, dpr, theme);

  const left = view.x;
  const top = view.y;
  const right = view.x + width / view.zoom;
  const bottom = view.y + height / view.zoom;

  applyView(ctx, view, dpr);
  ctx.imageSmoothingQuality = "high";
  for (const layer of board.layers) {
    if (!layer.visible) continue;
    for (const object of drawOrder(layer.objects)) {
      const box = bounds(object);
      if (box.x1 < left || box.x0 > right || box.y1 < top || box.y0 > bottom) continue;
      drawObject(ctx, object, pictures, theme);
    }
  }
}
