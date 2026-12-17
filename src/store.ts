// Saving and loading. Three places:
//  - pen settings in localStorage, so the pens are the same on every board
//  - the board being worked on in IndexedDB, so a reload loses nothing
//  - board files on disk, one bundle per board

import { BOARD_FORMAT, BOARD_VERSION } from "./types.js";
import type { Board, BoardObject, EraserMode, Layer, PenSlot } from "./types.js";
import { isZip, readZip, writeZip } from "./zip.js";
import type { ZipInput } from "./zip.js";

export interface PenSettings {
  pens: PenSlot[];
  activePen: number;
  eraserMode: EraserMode;
  highlighter?: PenSlot;
}

/** Picture files by their path inside the bundle. */
export type Pictures = Map<string, Blob>;

export interface Autosave {
  board: Board;
  view: { x: number; y: number; zoom: number };
  activeLayerId?: string;
}

const PENS_KEY = "whiteboard.pens.v1";
const DB_NAME = "whiteboard";
const DB_STORE = "boards";
const PICTURE_STORE = "pictures";
const AUTOSAVE_KEY = "autosave";
export const FILE_EXTENSION = ".board";
const BOARD_ENTRY = "board.json";

const PICTURE_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
};

/** The file extension to store a pasted picture under, from its type. */
export function pictureExtension(mimeType: string): string {
  for (const [extension, type] of Object.entries(PICTURE_TYPES)) {
    if (type === mimeType) return extension;
  }
  return "png";
}

// ---- Pen settings ----------------------------------------------------------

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

// ---- The board format ------------------------------------------------------

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function checkObject(object: BoardObject): void {
  if (!object || typeof object.id !== "string") throw new Error("The board has a damaged object.");
  if (object.type === "stroke") {
    const ok =
      typeof object.color === "string" &&
      isNumber(object.width) &&
      Array.isArray(object.points) &&
      object.points.length >= 3 &&
      object.points.length % 3 === 0 &&
      object.points.every(isNumber);
    if (!ok) throw new Error("The board has a damaged stroke.");
  } else if (object.type === "image") {
    const ok =
      isNumber(object.x) &&
      isNumber(object.y) &&
      isNumber(object.width) &&
      isNumber(object.height) &&
      typeof object.src === "string";
    if (!ok) throw new Error("The board has a damaged picture.");
  } else if (object.type === "text") {
    const ok =
      isNumber(object.x) &&
      isNumber(object.y) &&
      isNumber(object.width) &&
      isNumber(object.size) &&
      object.size > 0 &&
      typeof object.color === "string" &&
      typeof object.text === "string";
    if (!ok) throw new Error("The board has a damaged text box.");
  } else if (object.type === "note") {
    const ok =
      isNumber(object.x) &&
      isNumber(object.y) &&
      isNumber(object.width) &&
      isNumber(object.height) &&
      typeof object.color === "string" &&
      Array.isArray(object.objects);
    if (!ok) throw new Error("The board has a damaged sticky note.");
    for (const child of object.objects) {
      if (!child || (child.type as string) === "note") throw new Error("The board has a damaged sticky note.");
      checkObject(child);
    }
  } else {
    throw new Error("This board has something on it that this version of the app cannot show.");
  }
}

/**
 * Check that `data` is a board this version can open and bring it up to the
 * current version. Throws with a readable message when it is not.
 */
export function normalizeBoard(data: unknown): Board {
  const raw = data as { format?: unknown; version?: unknown; layers?: unknown };
  if (!raw || raw.format !== BOARD_FORMAT) throw new Error("This file is not a whiteboard board.");
  if (!isNumber(raw.version) || raw.version < 1) throw new Error("This board has no version.");
  if (raw.version > BOARD_VERSION) throw new Error("This board was saved by a newer version of the app.");
  if (!Array.isArray(raw.layers) || raw.layers.length === 0) throw new Error("The board has no layers.");

  const layers: Layer[] = [];
  for (const layer of raw.layers as Partial<Layer>[]) {
    if (!layer || typeof layer.id !== "string" || typeof layer.name !== "string" || !Array.isArray(layer.objects)) {
      throw new Error("The board has a damaged layer.");
    }
    for (const object of layer.objects) checkObject(object);
    layers.push({
      id: layer.id,
      name: layer.name,
      // Version 1 boards had no hide or lock. Later versions only added kinds of object.
      visible: layer.visible !== false,
      locked: layer.locked === true,
      objects: layer.objects,
    });
  }
  return { format: BOARD_FORMAT, version: BOARD_VERSION, layers };
}

/** The picture paths a board uses. */
export function picturesUsed(board: Board): Set<string> {
  const used = new Set<string>();
  for (const layer of board.layers) {
    for (const object of layer.objects) {
      if (object.type === "image") used.add(object.src);
      if (object.type !== "note") continue;
      for (const child of object.objects) {
        if (child.type === "image") used.add(child.src);
      }
    }
  }
  return used;
}

/** Pack a board and its pictures into one bundle: a zip with board.json and the picture files. */
export async function packBoard(board: Board, pictures: Pictures): Promise<Uint8Array> {
  const entries: ZipInput[] = [
    { name: BOARD_ENTRY, data: new TextEncoder().encode(JSON.stringify(board)), compress: true },
  ];
  for (const path of picturesUsed(board)) {
    const blob = pictures.get(path);
    if (blob) entries.push({ name: path, data: new Uint8Array(await blob.arrayBuffer()) });
  }
  return writeZip(entries);
}

/** Read a board file: a bundle, or the plain JSON file that the first version saved. */
export async function unpackBoard(bytes: Uint8Array): Promise<{ board: Board; pictures: Pictures }> {
  const pictures: Pictures = new Map();
  let text: string;

  if (isZip(bytes)) {
    const files = await readZip(bytes);
    const entry = files.get(BOARD_ENTRY);
    if (!entry) throw new Error("This file is not a whiteboard board.");
    text = new TextDecoder().decode(entry);
    for (const [path, data] of files) {
      if (path === BOARD_ENTRY) continue;
      const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
      pictures.set(path, new Blob([data as BlobPart], { type: PICTURE_TYPES[extension] ?? "application/octet-stream" }));
    }
  } else {
    text = new TextDecoder().decode(bytes);
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not a whiteboard board.");
  }
  return { board: normalizeBoard(data), pictures };
}

// ---- Autosave --------------------------------------------------------------

let dbPromise: Promise<IDBDatabase> | null = null;

/** One connection, kept open, so each save is a single quick write. */
function openDb(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      if (!db.objectStoreNames.contains(PICTURE_STORE)) db.createObjectStore(PICTURE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** The board as it was last left, with its pictures. Pictures no longer on the board are cleared out. */
export async function loadAutosave(): Promise<(Autosave & { pictures: Pictures }) | null> {
  try {
    const db = await openDb();
    const data = await done(db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(AUTOSAVE_KEY));
    if (!data) return null;
    const autosave = data as Autosave;
    const board = normalizeBoard(autosave.board);

    const used = picturesUsed(board);
    const pictures: Pictures = new Map();
    const tx = db.transaction(PICTURE_STORE, "readwrite");
    const store = tx.objectStore(PICTURE_STORE);
    for (const key of await done(store.getAllKeys())) {
      if (typeof key === "string" && used.has(key)) pictures.set(key, (await done(store.get(key))) as Blob);
      else store.delete(key);
    }
    return { board, view: autosave.view, activeLayerId: autosave.activeLayerId, pictures };
  } catch {
    return null;
  }
}

export async function saveAutosave(autosave: Autosave): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(DB_STORE, "readwrite");
  tx.objectStore(DB_STORE).put(autosave, AUTOSAVE_KEY);
  await finished(tx);
}

/** Pictures are stored once, apart from the board, so saving a stroke does not rewrite them. */
export async function savePictures(pictures: Pictures): Promise<void> {
  if (pictures.size === 0) return;
  const db = await openDb();
  const tx = db.transaction(PICTURE_STORE, "readwrite");
  for (const [path, blob] of pictures) tx.objectStore(PICTURE_STORE).put(blob, path);
  await finished(tx);
}

// ---- Board files -----------------------------------------------------------

// The File System Access API lets Save write back to the same file. Chromium
// browsers (Edge, Chrome) have it; elsewhere Save downloads a copy instead.
interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}
interface PickerWindow {
  showSaveFilePicker?: (options: object) => Promise<FileHandle>;
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>;
}

let currentFile: FileHandle | null = null;

export function forgetCurrentFile(): void {
  currentFile = null;
}

function isCancel(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** Save the board. Resolves with the file name, or null when the person cancelled. */
export async function saveBoardFile(board: Board, pictures: Pictures): Promise<string | null> {
  const bundle = new Blob([(await packBoard(board, pictures)) as BlobPart], { type: "application/zip" });
  const picker = window as unknown as PickerWindow;

  if (picker.showSaveFilePicker) {
    try {
      if (!currentFile) {
        currentFile = await picker.showSaveFilePicker({
          suggestedName: "untitled" + FILE_EXTENSION,
          types: [{ description: "Whiteboard board", accept: { "application/zip": [FILE_EXTENSION] } }],
        });
      }
      const writable = await currentFile.createWritable();
      await writable.write(bundle);
      await writable.close();
      return currentFile.name;
    } catch (error) {
      if (isCancel(error)) return null;
      throw error;
    }
  }

  const name = "untitled" + FILE_EXTENSION;
  const url = URL.createObjectURL(bundle);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Ask for a board file and read it. Resolves with null when the person cancelled. */
export async function openBoardFile(): Promise<{ board: Board; pictures: Pictures; name: string } | null> {
  const picker = window as unknown as PickerWindow;
  let file: File | null = null;
  let handle: FileHandle | null = null;

  if (picker.showOpenFilePicker) {
    try {
      [handle] = await picker.showOpenFilePicker({
        types: [
          {
            description: "Whiteboard board",
            accept: { "application/zip": [FILE_EXTENSION], "application/json": [".json"] },
          },
        ],
      });
      file = await handle.getFile();
    } catch (error) {
      if (isCancel(error)) return null;
      throw error;
    }
  } else {
    file = await new Promise<File | null>((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = FILE_EXTENSION + ",.json";
      input.onchange = () => resolve(input.files?.[0] ?? null);
      input.oncancel = () => resolve(null);
      input.click();
    });
  }
  if (!file) return null;

  const result = await unpackBoard(new Uint8Array(await file.arrayBuffer()));
  // Save goes back to the same file only when it is already a bundle.
  currentFile = handle && file.name.endsWith(FILE_EXTENSION) ? handle : null;
  return { ...result, name: file.name };
}

/** Save any file the app has made, such as an exported drawing. Resolves with its name, or null when cancelled. */
export async function saveFile(
  content: Blob,
  suggestedName: string,
  description: string,
  extension: string,
): Promise<string | null> {
  const picker = window as unknown as PickerWindow;
  if (picker.showSaveFilePicker) {
    try {
      const handle = await picker.showSaveFilePicker({
        suggestedName,
        types: [{ description, accept: { [content.type]: [extension] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      return handle.name;
    } catch (error) {
      if (isCancel(error)) return null;
      throw error;
    }
  }
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = suggestedName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return suggestedName;
}
