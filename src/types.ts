// The board file format. A board is saved as its objects, never as pixels.

/** One pen stroke. `points` is flat: x, y, pressure, x, y, pressure, ... in canvas units. */
export interface Stroke {
  type: "stroke";
  id: string;
  color: string;
  /** Pen thickness in canvas units at normal pressure. */
  width: number;
  points: number[];
  /**
   * A highlighter stroke: one even width whatever the pressure, see-through,
   * and it darkens what is under it instead of covering it.
   */
  highlight?: boolean;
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

/** A box of pasted text. It wraps to `width`; its height follows from the text. */
export interface TextObject {
  type: "text";
  id: string;
  /** Top-left corner and wrap width in canvas units. */
  x: number;
  y: number;
  width: number;
  /** Font size in canvas units. */
  size: number;
  color: string;
  text: string;
}

/**
 * A sticky note. It acts as a small layer of its own: it is always drawn on
 * top of the other things on its layer, and the ink on it belongs to it.
 */
export interface NoteObject {
  type: "note";
  id: string;
  /** Top-left corner and size in canvas units. */
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  /** What is on the note. Positions are measured from the note's top-left corner, so everything moves with the note. */
  objects: NoteChild[];
}

/** A sticky note can hold anything except another note. */
export type NoteChild = Stroke | ImageObject | TextObject;

export type BoardObject = NoteChild | NoteObject;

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

export type Corner = "top-left" | "top-right" | "bottom-left" | "bottom-right";

export interface InfoRow {
  label: string;
  value: string;
}

/** The title block of a blueprint: a few label and value rows in one corner of the screen. */
export interface InfoPanel {
  visible: boolean;
  corner: Corner;
  /** The first row is the title and runs the full width. */
  rows: InfoRow[];
}

export interface Board {
  format: "whiteboard-board";
  version: 4;
  /** Bottom layer first. */
  layers: Layer[];
  /** Only shown in blueprint mode. Boards saved before it existed have none. */
  info?: InfoPanel;
}

export interface PenSlot {
  color: string;
  width: number;
}

export type Tool = "pen" | "highlighter" | "eraser" | "lasso" | "text";

/** "partial" rubs out part of a line; "stroke" removes the whole stroke. */
export type EraserMode = "partial" | "stroke";

export const BOARD_FORMAT = "whiteboard-board";
export const BOARD_VERSION = 4;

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
