// Saving and loading. Three places:
//  - pen settings in localStorage, so the pens are the same on every board
//  - the board being worked on in IndexedDB, so a reload loses nothing
//  - board files on disk, one JSON file per board

import { BOARD_FORMAT, BOARD_VERSION } from "./types.js";
import type { Board, EraserMode, PenSlot } from "./types.js";

export interface PenSettings {
  pens: PenSlot[];
  activePen: number;
  eraserMode: EraserMode;
}

export interface Autosave {
  board: Board;
  view: { x: number; y: number; zoom: number };
}

const PENS_KEY = "whiteboard.pens.v1";
const DB_NAME = "whiteboard";
const DB_STORE = "boards";
const AUTOSAVE_KEY = "autosave";
export const FILE_EXTENSION = ".board.json";

export function loadPenSettings(): PenSettings | null {
  try {
    const raw = localStorage.getItem(PENS_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as PenSettings;
    if (!Array.isArray(data.pens) || data.pens.length !== 4) return null;
    for (const pen of data.pens) {
      if (typeof pen.color !== "string" || typeof pen.width !== "number") return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function savePenSettings(settings: PenSettings): void {
  try {
    localStorage.setItem(PENS_KEY, JSON.stringify(settings));
  } catch {
    // Storage can be blocked or full. The pens still work for this visit.
  }
}

let dbPromise: Promise<IDBDatabase> | null = null;

/** One connection, kept open, so each save is a single quick write. */
function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(DB_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

export async function loadAutosave(): Promise<Autosave | null> {
  try {
    const db = await openDb();
    const data = await new Promise<unknown>((resolve, reject) => {
      const request = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(AUTOSAVE_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!data) return null;
    const autosave = data as Autosave;
    validateBoard(autosave.board);
    return autosave;
  } catch {
    return null;
  }
}

export async function saveAutosave(autosave: Autosave): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(DB_STORE, "readwrite");
    tx.objectStore(DB_STORE).put(autosave, AUTOSAVE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Throws with a readable message when `data` is not a board this version can open. */
export function validateBoard(data: unknown): asserts data is Board {
  const board = data as Board;
  if (!board || board.format !== BOARD_FORMAT) throw new Error("This file is not a whiteboard board.");
  if (board.version !== BOARD_VERSION) throw new Error("This board was saved by a newer version of the app.");
  if (!Array.isArray(board.layers) || board.layers.length === 0) throw new Error("The board has no layers.");
  for (const layer of board.layers) {
    if (typeof layer.id !== "string" || typeof layer.name !== "string" || !Array.isArray(layer.objects)) {
      throw new Error("The board has a damaged layer.");
    }
    for (const object of layer.objects) {
      const ok =
        object.type === "stroke" &&
        typeof object.id === "string" &&
        typeof object.color === "string" &&
        typeof object.width === "number" &&
        Array.isArray(object.points) &&
        object.points.length >= 3 &&
        object.points.length % 3 === 0 &&
        object.points.every((value) => typeof value === "number" && Number.isFinite(value));
      if (!ok) throw new Error("The board has a damaged stroke.");
    }
  }
}

export function serializeBoard(board: Board): string {
  return JSON.stringify(board);
}

export function parseBoard(text: string): Board {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  validateBoard(data);
  return data;
}

// The File System Access API lets Save write back to the same file. Chromium
// browsers (Edge, Chrome) have it; elsewhere Save downloads a copy instead.
interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
}
interface PickerWindow {
  showSaveFilePicker?: (options: object) => Promise<FileHandle>;
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>;
}

const pickerTypes = [{ description: "Whiteboard board", accept: { "application/json": [".json"] } }];
let currentFile: FileHandle | null = null;

export function forgetCurrentFile(): void {
  currentFile = null;
}

function isCancel(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Save the board. Resolves with the file name, or null when the person cancelled. */
export async function saveBoardFile(board: Board): Promise<string | null> {
  const text = serializeBoard(board);
  const picker = window as unknown as PickerWindow;

  if (picker.showSaveFilePicker) {
    try {
      if (!currentFile) {
        currentFile = await picker.showSaveFilePicker({ suggestedName: "board" + FILE_EXTENSION, types: pickerTypes });
      }
      const writable = await currentFile.createWritable();
      await writable.write(text);
      await writable.close();
      return currentFile.name;
    } catch (error) {
      if (isCancel(error)) return null;
      throw error;
    }
  }

  const name = "board" + FILE_EXTENSION;
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Ask for a board file and read it. Resolves with null when the person cancelled. */
export async function openBoardFile(): Promise<{ board: Board; name: string } | null> {
  const picker = window as unknown as PickerWindow;

  if (picker.showOpenFilePicker) {
    try {
      const [handle] = await picker.showOpenFilePicker({ types: pickerTypes });
      const file = await handle.getFile();
      const board = parseBoard(await file.text());
      currentFile = handle;
      return { board, name: handle.name };
    } catch (error) {
      if (isCancel(error)) return null;
      throw error;
    }
  }

  const file = await new Promise<File | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
  if (!file) return null;
  return { board: parseBoard(await file.text()), name: file.name };
}
