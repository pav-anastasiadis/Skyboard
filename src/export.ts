// Export a board as an SVG drawing, for sharing and printing. The drawing
// holds everything on the visible layers and stays sharp at any size.

import {
  BLUEPRINT_INK,
  BLUEPRINT_PAPER,
  INFO_FONT,
  INFO_LINE_HEIGHT,
  INFO_WIDTH,
  inkFor,
  layoutInfo,
  paperFor,
  themeOf,
} from "./blueprint.js";
import type { Theme } from "./blueprint.js";
import { bounds, drawOrder, HIGHLIGHT_OPACITY, layoutText, PAPER, TEXT_FONT, widthAt } from "./render.js";
import type { Box } from "./render.js";
import type { Board, BoardObject, InfoPanel, Stroke } from "./types.js";

const MARGIN = 24;

/** Where the title block's text sits in a cell, the same as on screen. */
const INFO_PAD = 8;
const INFO_LABEL_SIZE = 10;
const INFO_VALUE_SIZE = 13;
const INFO_LABEL_Y = 14;
const INFO_VALUE_Y = 30;
const INFO_LABEL_OPACITY = 0.7;

function num(value: number): string {
  return String(Math.round(value * 100) / 100);
}

function escape(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The same curve the canvas draws: through the midpoints, with each point as a control. */
function strokeSvg(stroke: Stroke, theme: Theme): string {
  const p = stroke.points;
  const n = p.length / 3;
  const color = escape(stroke.highlight ? stroke.color : inkFor(stroke.color, theme));

  if (stroke.highlight) {
    const style = `opacity="${HIGHLIGHT_OPACITY}" style="mix-blend-mode:multiply"`;
    if (n === 1) return `<circle cx="${num(p[0])}" cy="${num(p[1])}" r="${num(stroke.width / 2)}" fill="${color}" ${style}/>`;
    let d = `M${num(p[0])} ${num(p[1])}`;
    for (let i = 1; i < n - 1; i++) {
      d += `Q${num(p[i * 3])} ${num(p[i * 3 + 1])} ${num((p[i * 3] + p[i * 3 + 3]) / 2)} ${num((p[i * 3 + 1] + p[i * 3 + 4]) / 2)}`;
    }
    d += `L${num(p[n * 3 - 3])} ${num(p[n * 3 - 2])}`;
    return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${num(stroke.width)}" stroke-linecap="round" stroke-linejoin="round" ${style}/>`;
  }

  if (n === 1) {
    return `<circle cx="${num(p[0])}" cy="${num(p[1])}" r="${num(widthAt(stroke.width, p[2]) / 2)}" fill="${color}"/>`;
  }

  // A path has one width, so a new one starts wherever the pressure changes.
  const paths: string[] = [];
  let penX = p[0];
  let penY = p[1];
  let pathWidth = widthAt(stroke.width, p[2]);
  let d = `M${num(penX)} ${num(penY)}`;
  const flush = (): void => {
    paths.push(`<path d="${d}" stroke-width="${num(pathWidth)}"/>`);
  };
  for (let i = 1; i < n; i++) {
    const x = p[i * 3];
    const y = p[i * 3 + 1];
    const w = widthAt(stroke.width, p[i * 3 + 2]);
    if (Math.abs(w - pathWidth) > 0.02) {
      flush();
      d = `M${num(penX)} ${num(penY)}`;
      pathWidth = w;
    }
    if (i === n - 1) {
      d += `L${num(x)} ${num(y)}`;
    } else {
      penX = (x + p[i * 3 + 3]) / 2;
      penY = (y + p[i * 3 + 4]) / 2;
      d += `Q${num(x)} ${num(y)} ${num(penX)} ${num(penY)}`;
    }
  }
  flush();
  return `<g fill="none" stroke="${color}" stroke-linecap="round" stroke-linejoin="round">${paths.join("")}</g>`;
}

function objectSvg(object: BoardObject, pictures: Map<string, string>, clips: string[], theme: Theme): string {
  switch (object.type) {
    case "stroke":
      return strokeSvg(object, theme);
    case "image": {
      const href = pictures.get(object.src);
      const place = `x="${num(object.x)}" y="${num(object.y)}" width="${num(object.width)}" height="${num(object.height)}"`;
      if (!href) return `<rect ${place} fill="#eceef1" stroke="#c3c8d0"/>`;
      return `<image ${place} preserveAspectRatio="none" href="${escape(href)}"/>`;
    }
    case "text": {
      const step = object.size * 1.35;
      const lines = layoutText(object)
        .lines.map((line, i) => `<tspan x="${num(object.x)}" y="${num(object.y + step * (i + 0.5))}">${escape(line)}</tspan>`)
        .join("");
      return `<text font-family="${escape(TEXT_FONT)}" font-size="${num(object.size)}" fill="${escape(inkFor(object.color, theme))}" dominant-baseline="central" xml:space="preserve">${lines}</text>`;
    }
    case "note": {
      const id = "note-" + clips.length;
      const size = `width="${num(object.width)}" height="${num(object.height)}"`;
      clips.push(`<clipPath id="${id}"><rect ${size}/></clipPath>`);
      const lift = Math.min(object.width, object.height) * 0.02;
      // A note keeps its own paper on a blueprint, so its ink stays as it is.
      const inside = object.objects.map((child) => objectSvg(child, pictures, clips, "paper")).join("");
      return (
        `<g transform="translate(${num(object.x)} ${num(object.y)})">` +
        `<rect x="${num(lift * 0.6)}" y="${num(lift * 1.4)}" ${size} fill="#1b1f23" opacity="0.16"/>` +
        `<rect ${size} fill="${escape(object.color)}"/>` +
        `<g clip-path="url(#${id})">${inside}</g></g>`
      );
    }
  }
}

/** The title block with its top-left corner at `x`, `y`. */
function infoSvg(info: InfoPanel, x: number, y: number): string {
  const cells = layoutInfo(info.rows);
  const lines = cells.length === 0 ? 0 : cells[cells.length - 1].line + 1;
  const half = INFO_WIDTH / 2;
  const parts: string[] = [];

  for (const cell of cells) {
    const left = cell.column * half;
    const top = cell.line * INFO_LINE_HEIGHT;
    const width = cell.wide ? INFO_WIDTH : half;

    parts.push(
      `<rect x="${num(left)}" y="${num(top)}" width="${num(width)}" height="${INFO_LINE_HEIGHT}" fill="none"/>` +
        `<text x="${num(left + INFO_PAD)}" y="${num(top + INFO_LABEL_Y)}" font-size="${INFO_LABEL_SIZE}" opacity="${INFO_LABEL_OPACITY}" stroke="none">${escape(cell.row.label)}</text>` +
        `<text x="${num(left + INFO_PAD)}" y="${num(top + INFO_VALUE_Y)}" font-size="${INFO_VALUE_SIZE}" stroke="none">${escape(cell.row.value)}</text>`,
    );
  }

  return (
    `<g data-info="title-block" transform="translate(${num(x)} ${num(y)})" font-family="${escape(INFO_FONT)}" fill="${BLUEPRINT_INK}" stroke="${BLUEPRINT_INK}" xml:space="preserve">` +
    `<rect width="${INFO_WIDTH}" height="${lines * INFO_LINE_HEIGHT}" fill="${BLUEPRINT_PAPER}" stroke-width="1.5"/>` +
    parts.join("") +
    `</g>`
  );
}

/**
 * The board as an SVG document, or null when there is nothing on a visible
 * layer. `pictures` maps a picture's path in the bundle to a data: URL, so
 * the drawing is one file with its pictures inside it.
 */
export function boardToSvg(board: Board, pictures: Map<string, string>): string | null {
  const theme = themeOf(board);
  let area: Box | null = null;
  const clips: string[] = [];
  const layers: string[] = [];

  for (const layer of board.layers) {
    if (!layer.visible) continue;
    const parts: string[] = [];
    for (const object of drawOrder(layer.objects)) {
      const box = bounds(object);
      if (!area) area = { ...box };
      else {
        area.x0 = Math.min(area.x0, box.x0);
        area.y0 = Math.min(area.y0, box.y0);
        area.x1 = Math.max(area.x1, box.x1);
        area.y1 = Math.max(area.y1, box.y1);
      }
      parts.push(objectSvg(object, pictures, clips, theme));
    }
    // Each layer is its own group, so a highlighter only tints its own layer and what is under it.
    layers.push(`<g data-layer="${escape(layer.name)}">${parts.join("")}</g>`);
  }
  if (!area) return null;

  // The title block gets a strip of its own above or below the drawing, so it never covers it.
  const info = theme === "blueprint" && board.info?.visible && board.info.rows.length > 0 ? board.info : null;
  let block = "";
  if (info) {
    const cells = layoutInfo(info.rows);
    const blockHeight = (cells[cells.length - 1].line + 1) * INFO_LINE_HEIGHT;
    const onTop = info.corner.startsWith("top");
    const onLeft = info.corner.endsWith("left");

    area.x1 = Math.max(area.x1, area.x0 + INFO_WIDTH);
    const blockX = onLeft ? area.x0 : area.x1 - INFO_WIDTH;
    const blockY = onTop ? area.y0 - MARGIN - blockHeight : area.y1 + MARGIN;
    if (onTop) {
      area.y0 = blockY;
    } else {
      area.y1 = blockY + blockHeight;
    }

    block = infoSvg(info, blockX, blockY);
  }

  const x = area.x0 - MARGIN;
  const y = area.y0 - MARGIN;
  const width = area.x1 - area.x0 + 2 * MARGIN;
  const height = area.y1 - area.y0 + 2 * MARGIN;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(width)}" height="${num(height)}" viewBox="${num(x)} ${num(y)} ${num(width)} ${num(height)}">` +
    `<defs>${clips.join("")}</defs>` +
    `<rect x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(height)}" fill="${paperFor(theme, PAPER)}"/>` +
    layers.join("") +
    block +
    `</svg>`
  );
}
