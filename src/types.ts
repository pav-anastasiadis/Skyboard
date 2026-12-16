// The board file format. A board is saved as its objects, never as pixels.

/** One pen stroke. `points` is flat: x, y, pressure, x, y, pressure, ... in canvas units. */
export interface Stroke {
  type: "stroke";
  id: string;
  color: string;
  /** Pen thickness in canvas units at normal pressure. */
  width: number;
  points: number[];
}

/** Text boxes and images join this union in a later slice. */
export type BoardObject = Stroke;

export interface Layer {
  id: string;
  name: string;
  objects: BoardObject[];
}

export interface Board {
  format: "whiteboard-board";
  version: 1;
  /** Bottom layer first. */
  layers: Layer[];
}

export interface PenSlot {
  color: string;
  width: number;
}

export type Tool = "pen" | "eraser";

/** "partial" rubs out part of a line; "stroke" removes the whole stroke. */
export type EraserMode = "partial" | "stroke";

export const BOARD_FORMAT = "whiteboard-board";
export const BOARD_VERSION = 1;

let idCounter = 0;
export function newId(): string {
  idCounter += 1;
  return Date.now().toString(36) + "-" + idCounter.toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

export function newBoard(): Board {
  return {
    format: BOARD_FORMAT,
    version: BOARD_VERSION,
    layers: [{ id: newId(), name: "Layer 1", objects: [] }],
  };
}
