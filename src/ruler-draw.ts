// Drawing the rulers and the protractor. They are see-through, sit on top of
// the board, and their marks are tied to the canvas: zoom in and the marks
// spread out with the drawing, so a line measured as 5 cm still measures 5 cm.

import { applyView, TEXT_FONT } from "./render.js";
import {
  handlesOf,
  pickStep,
  SHORT_LENGTH,
  shownAngle,
  sizes,
  toLocal,
  UNITS_PER_CM,
} from "./ruler-geometry.js";
import type { Ruler } from "./ruler-geometry.js";
import type { View } from "./view.js";

const BODY = "rgba(224, 233, 246, 0.55)";
const OUTLINE = "rgba(58, 72, 96, 0.8)";
const MARK = "rgba(34, 46, 68, 0.9)";
const HANDLE = "#1f5fd6";

/** Write a label that stays the right way up whichever way the tool is turned. */
function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, flipped: boolean): void {
  if (!flipped) {
    ctx.fillText(text, x, y);
    return;
  }
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.PI);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawStraight(ctx: CanvasRenderingContext2D, ruler: Ruler, zoom: number, from: number, to: number): void {
  const px = 1 / zoom;
  const half = sizes(zoom).thickness / 2;
  // The short ruler counts from its left end. The long one counts both ways from its zero mark.
  const zero = ruler.kind === "short" ? -SHORT_LENGTH / 2 : 0;

  ctx.fillStyle = BODY;
  ctx.fillRect(from, -half, to - from, 2 * half);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = px;
  ctx.beginPath();
  if (ruler.kind === "short") ctx.rect(from, -half, to - from, 2 * half);
  else {
    ctx.moveTo(from, -half);
    ctx.lineTo(to, -half);
    ctx.moveTo(from, half);
    ctx.lineTo(to, half);
  }
  ctx.stroke();

  // Marks get sparser as the view zooms out, so they never crowd together.
  const cmOnScreen = UNITS_PER_CM * zoom;
  const step = pickStep([0.1, 0.5, 1, 5, 10, 50, 100], cmOnScreen, 3.5);
  const labelStep = pickStep([1, 2, 5, 10, 20, 50, 100, 200, 500], cmOnScreen, 34);
  const stepUnits = step * UNITS_PER_CM;
  const first = Math.ceil((from - zero) / stepUnits - 1e-6);
  const last = Math.floor((to - zero) / stepUnits + 1e-6);

  const flipped = Math.cos(ruler.angle) < 0;
  ctx.strokeStyle = MARK;
  ctx.fillStyle = MARK;
  ctx.font = `${11 * px}px ${TEXT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.beginPath();
  for (let k = first; k <= last; k++) {
    const mm = Math.round(k * step * 10);
    const u = zero + (mm / 10) * UNITS_PER_CM;
    const labelled = mm % (labelStep * 10) === 0;
    const length = (labelled ? 16 : mm % 10 === 0 ? 12 : mm % 5 === 0 ? 9 : 6) * px;
    ctx.moveTo(u, -half);
    ctx.lineTo(u, -half + length);
    ctx.moveTo(u, half);
    ctx.lineTo(u, half - length);
    if (labelled) label(ctx, String(Math.abs(mm / 10)), u, flipped ? half - 25 * px : -half + 25 * px, flipped);
  }
  ctx.stroke();
}

function drawProtractor(ctx: CanvasRenderingContext2D, ruler: Ruler, zoom: number): void {
  const px = 1 / zoom;
  const radius = sizes(zoom).radius;

  ctx.beginPath();
  ctx.moveTo(-radius, 0);
  ctx.lineTo(radius, 0);
  ctx.arc(0, 0, radius, 0, Math.PI, true);
  ctx.closePath();
  ctx.fillStyle = BODY;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = px;
  ctx.stroke();

  const degreeOnScreen = (radius * zoom * Math.PI) / 180;
  const step = pickStep([1, 5, 10], degreeOnScreen, 3);
  const labelStep = pickStep([10, 30, 90], degreeOnScreen, 2.4);
  const flipped = Math.cos(ruler.angle) < 0;

  ctx.strokeStyle = MARK;
  ctx.fillStyle = MARK;
  ctx.font = `${11 * px}px ${TEXT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.beginPath();
  for (let degrees = 0; degrees <= 180; degrees += step) {
    const angle = (degrees * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = -Math.sin(angle);
    const length = (degrees % 10 === 0 ? 14 : degrees % 5 === 0 ? 10 : 6) * px;
    ctx.moveTo(cos * radius, sin * radius);
    ctx.lineTo(cos * (radius - length), sin * (radius - length));
    if (degrees % labelStep === 0) {
      const at = radius - 27 * px;
      label(ctx, String(degrees), cos * at, sin * at, flipped);
    }
  }
  // The centre point, where the corner of the angle goes.
  ctx.moveTo(-9 * px, 0);
  ctx.lineTo(9 * px, 0);
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -9 * px);
  ctx.moveTo(22 * px, 0);
  ctx.arc(0, 0, 22 * px, 0, Math.PI, true);
  ctx.stroke();
}

function pill(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, dark: boolean): void {
  ctx.font = `600 12px ${TEXT_FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const width = ctx.measureText(text).width + 14;
  ctx.beginPath();
  ctx.roundRect(x - width / 2, y - 10, width, 20, 10);
  ctx.fillStyle = dark ? "#1b1f23" : "#ffffff";
  ctx.fill();
  if (!dark) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(58, 72, 96, 0.35)";
    ctx.stroke();
  }
  ctx.fillStyle = dark ? "#ffffff" : "#1b1f23";
  ctx.fillText(text, x, y + 0.5);
}

/** The two handles and the angle. They stay the same size on screen at any zoom. */
function drawHandles(ctx: CanvasRenderingContext2D, ruler: Ruler, view: View, centreX: number, centreY: number): void {
  const handles = handlesOf(ruler, view.zoom, centreX, centreY);
  const screen = ([x, y]: [number, number]): [number, number] => [(x - view.x) * view.zoom, (y - view.y) * view.zoom];
  const [gx, gy] = screen(handles.grip);
  const [tx, ty] = screen(handles.turn);

  ctx.lineWidth = 1.5;
  ctx.strokeStyle = HANDLE;
  ctx.fillStyle = "#ffffff";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Move: a four-way arrow.
  ctx.beginPath();
  ctx.arc(gx, gy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + dx * 7, gy + dy * 7);
    ctx.moveTo(gx + dx * 7 - (dx + dy) * 2.5, gy + dy * 7 - (dy + dx) * 2.5);
    ctx.lineTo(gx + dx * 7, gy + dy * 7);
    ctx.lineTo(gx + dx * 7 - (dx - dy) * 2.5, gy + dy * 7 - (dy - dx) * 2.5);
  }
  ctx.stroke();

  // Turn: a curved arrow.
  ctx.beginPath();
  ctx.arc(tx, ty, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(tx, ty, 5.5, -Math.PI * 0.15, Math.PI * 1.35);
  ctx.moveTo(tx + 5.5, ty - 6.5);
  ctx.lineTo(tx + 5, ty - 1.2);
  ctx.lineTo(tx + 9.6, ty - 3.2);
  ctx.stroke();

  pill(ctx, shownAngle(ruler) + "°", gx, gy - 28, false);
}

/** Draw every tool that is out, with its handles. `width` and `height` are in CSS pixels. */
export function drawRulers(
  ctx: CanvasRenderingContext2D,
  rulers: Ruler[],
  view: View,
  width: number,
  height: number,
  dpr: number,
): void {
  if (rulers.length === 0) return;
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  const reach = Math.hypot(width, height) / view.zoom;

  for (const ruler of rulers) {
    ctx.save();
    applyView(ctx, view, dpr);
    ctx.translate(ruler.x, ruler.y);
    ctx.rotate(ruler.angle);
    if (ruler.kind === "protractor") {
      drawProtractor(ctx, ruler, view.zoom);
    } else if (ruler.kind === "short") {
      drawStraight(ctx, ruler, view.zoom, -SHORT_LENGTH / 2, SHORT_LENGTH / 2);
    } else {
      // The long ruler has no ends: draw the stretch that can be on screen.
      const [along] = toLocal(ruler, centreX, centreY);
      drawStraight(ctx, ruler, view.zoom, along - reach, along + reach);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (const ruler of rulers) drawHandles(ctx, ruler, view, centreX, centreY);
  ctx.restore();
}

/** A small dark label by the pen, for the length or angle being drawn. Screen pixels. */
export function drawReadout(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, dpr: number): void {
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  pill(ctx, text, x, y, true);
  ctx.restore();
}
