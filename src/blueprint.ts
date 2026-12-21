// Blueprint mode, an easter egg: name a layer "Blueprint" and the board turns
// into a blueprint. The paper goes blue, the grid becomes white lines and the
// default black ink is shown white. Nothing on the board is changed: hide or
// rename the layer and the board looks as it did.

import type { Board, Corner, InfoPanel, InfoRow } from "./types.js";

export type Theme = "paper" | "blueprint";

export const DEFAULT_INK = "#1b1f23";
export const BLUEPRINT_PAPER = "#1f4e8c";
export const BLUEPRINT_INK = "#ffffff";

export const CORNERS: Corner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
export const MAX_INFO_ROWS = 9;
export const MAX_INFO_TEXT = 40;

/** The title block's measurements, shared by the screen and the exported drawing. */
export const INFO_WIDTH = 240;
export const INFO_LINE_HEIGHT = 40;
export const INFO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

const MAGIC_NAME = "blueprint";

/**
 * True for any way of typing the name: case, spaces, hyphens and accents are
 * ignored, so "Blue Print", "BLUE-PRINT" and "blüeprint" all count.
 */
export function isBlueprintName(name: string): boolean {
  const letters = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

  return letters === MAGIC_NAME;
}

/** Blueprint while a visible layer has the name, so the layer's eye turns the mode off. */
export function themeOf(board: Board): Theme {
  const on = board.layers.some((layer) => layer.visible && isBlueprintName(layer.name));

  return on ? "blueprint" : "paper";
}

/** The colour to show ink in. Only the default black changes, and only on a blueprint. */
export function inkFor(color: string, theme: Theme): string {
  if (theme !== "blueprint") {
    return color;
  }

  return color.toLowerCase() === DEFAULT_INK ? BLUEPRINT_INK : color;
}

export function paperFor(theme: Theme, paper: string): string {
  return theme === "blueprint" ? BLUEPRINT_PAPER : paper;
}

/** The title block a board starts with. `today` is written as 2026-12-17. */
export function newInfoPanel(today: string): InfoPanel {
  return {
    visible: true,
    corner: "bottom-right",
    rows: [
      { label: "Title", value: "Untitled" },
      { label: "Drawn by", value: "" },
      { label: "Date", value: today },
      { label: "Scale", value: "1 : 1" },
      { label: "Rev", value: "A" },
    ],
  };
}

export interface InfoCell {
  row: InfoRow;
  /** Column 0 or 1, and the line it is on. */
  column: number;
  line: number;
  /** The title, and a last row left alone on its line, run the full width. */
  wide: boolean;
}

/**
 * Where each row goes in the block: the title on top, the rest two to a line.
 *
 *   +-------------------+
 *   | Title             |
 *   +---------+---------+
 *   | Drawn by| Date    |
 *   +---------+---------+
 *   | Scale   | Rev     |
 *   +---------+---------+
 */
export function layoutInfo(rows: InfoRow[]): InfoCell[] {
  return rows.map((row, index) => {
    if (index === 0) {
      return { row, column: 0, line: 0, wide: true };
    }

    const column = (index - 1) % 2;
    const line = 1 + Math.floor((index - 1) / 2);
    const alone = index === rows.length - 1 && column === 0;

    return { row, column, line, wide: alone };
  });
}
