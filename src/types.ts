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

/** A pasted picture. The picture itself is a file inside the board bundle. */
export interface ImageObject {
  type: "image";
  id: string;
  /** Top-left corner and size in canvas units. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Path of the picture file inside the bundle, such as "images/abc.png". */
  src: string;
}

/** Text boxes join this union in a later slice. */
export type BoardObject = Stroke | ImageObject;

export interface Layer {
  id: string;
  name: string;
  /** A hidden layer is not drawn and cannot be changed. */
  visible: boolean;
  /** A locked layer is drawn but cannot be changed. */
  locked: boolean;
  /** Bottom object first. */
  objects: BoardObject[];
}

export interface Board {
  format: "whiteboard-board";
  version: 2;
  /** Bottom layer first. */
  layers: Layer[];
}

export interface PenSlot {
  color: string;
  width: number;
}

export type Tool = "pen" | "eraser" | "lasso";

/** "partial" rubs out part of a line; "stroke" removes the whole stroke. */
export type EraserMode = "partial" | "stroke";

export const BOARD_FORMAT = "whiteboard-board";
export const BOARD_VERSION = 2;

let idCounter = 0;
export function newId(): string {
  idCounter += 1;
  return Date.now().toString(36) + "-" + idCounter.toString(36) + "-" + Math.random().toString(36).slice(2, 6);
}

export function newLayer(name: string): Layer {
  return { id: newId(), name, visible: true, locked: false, objects: [] };
}

export function newBoard(): Board {
  return { format: BOARD_FORMAT, version: BOARD_VERSION, layers: [newLayer("Layer 1")] };
}
