import { eraseCircle, hitsStroke } from "./erase.js";
import {
  applyView,
  bounds,
  boundsOfAll,
  drawOrder,
  drawStroke,
  layoutText,
  maxWidth,
  measureLine,
  renderBoard,
  widthAt,
} from "./render.js";
import type { Box } from "./render.js";
import {
  forgetCurrentFile,
  loadAutosave,
  loadPenSettings,
  openBoardFile,
  pictureExtension,
  picturesUsed,
  saveAutosave,
  saveBoardFile,
  savePenSettings,
  savePictures,
} from "./store.js";
import type { Pictures } from "./store.js";
import { drawReadout, drawRulers } from "./ruler-draw.js";
import { contains, findSnap, handlesOf, positionOnEdge, rotateAbout, snapToEdge, UNITS_PER_CM } from "./ruler-geometry.js";
import type { Edge, Ruler, RulerKind } from "./ruler-geometry.js";
import { splitByRect } from "./split.js";
import { Toolbar } from "./toolbar.js";
import { lassoCatches, scaleObject, translateObject } from "./transform.js";
import { newBoard, newId, newLayer } from "./types.js";
import type {
  Board,
  BoardObject,
  EraserMode,
  ImageObject,
  Layer,
  NoteObject,
  PenSlot,
  Stroke,
  TextObject,
  Tool,
} from "./types.js";
import { View } from "./view.js";

// ---- State -----------------------------------------------------------------

const DEFAULT_PENS: PenSlot[] = [
  { color: "#1b1f23", width: 3 },
  { color: "#1f5fd6", width: 3 },
  { color: "#d62839", width: 3 },
  { color: "#1a8f4c", width: 3 },
];
/** Eraser sizes in screen pixels, so the eraser feels the same at any zoom. */
const ERASER_RADIUS: Record<EraserMode, number> = { partial: 12, stroke: 7 };
const HISTORY_LIMIT = 200;
/** Screen pixels between the selected objects and the frame drawn around them. */
const SELECTION_PAD = 8;
const HANDLE_REACH = 16;
const SELECT_BLUE = "#1f5fd6";
const NOTE_COLORS = ["#fff3a6", "#ffd3e0", "#cfe6ff", "#d3f2c9"];
/** A new sticky note's side in screen pixels. */
const NOTE_SIZE = 220;
const TEXT_COLOR = "#1b1f23";
/** Pasted text: its size and widest line in screen pixels, and the most characters kept. */
const TEXT_SIZE = 18;
const TEXT_MAX_WIDTH = 480;
const TEXT_MAX_LENGTH = 20000;
/** How close to a ruler's edge, in screen pixels, a stroke must start to follow it. */
const SNAP_REACH = 16;
/** How close to a ruler's handle, in screen pixels, a press must be to take hold of it. */
const HANDLE_GRAB = 18;
const DEGREE = Math.PI / 180;

const saved = loadPenSettings();
let pens: PenSlot[] = saved?.pens ?? DEFAULT_PENS.map((pen) => ({ ...pen }));
let activePen = saved && saved.activePen >= 0 && saved.activePen < 4 ? saved.activePen : 0;
let eraserMode: EraserMode = saved?.eraserMode === "stroke" ? "stroke" : "partial";
let tool: Tool = "pen";

// Layers and objects are never changed in place. Every change makes a new
// `board.layers` list, which is what makes undo cheap: a step is just the old list.
let board: Board = newBoard();
let activeId = board.layers[0].id;
const view = new View();

/** Ids of the objects the lasso has picked up. They are always on the active layer. */
let selection = new Set<string>();
/**
 * The rulers and protractor that are out. They are tools, not part of the
 * board: they are not saved with it and undo does not touch them. Each one is
 * moved and turned in place.
 */
const rulers: Ruler[] = [];
/** New sticky notes take the colour that was picked last. */
let noteColor = NOTE_COLORS[0];

interface Picture {
  blob: Blob;
  bitmap: ImageBitmap;
}
/** Pasted pictures by their path in the board bundle. */
const pictures = new Map<string, Picture>();
const pictureSource = (src: string): CanvasImageSource | undefined => pictures.get(src)?.bitmap;

interface Snapshot {
  layers: Layer[];
  activeId: string;
}
const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];
const snapshot = (): Snapshot => ({ layers: board.layers, activeId });

/** The layer the pen writes on. */
function activeLayer(): Layer {
  return board.layers.find((layer) => layer.id === activeId) ?? board.layers[board.layers.length - 1];
}

function setActiveObjects(objects: BoardObject[]): void {
  const id = activeLayer().id;
  board.layers = board.layers.map((layer) => (layer.id === id ? { ...layer, objects } : layer));
}

/** False, with a note on screen, when the active layer is hidden or locked. */
function canChangeLayer(): boolean {
  const layer = activeLayer();
  if (!layer.visible) {
    showToast(`${layer.name} is hidden. Show it to change it.`);
    return false;
  }
  if (layer.locked) {
    showToast(`${layer.name} is locked. Unlock it to change it.`);
    return false;
  }
  return true;
}

// ---- Canvases --------------------------------------------------------------

const boardCanvas = document.getElementById("board") as HTMLCanvasElement;
const liveCanvas = document.getElementById("live") as HTMLCanvasElement;
const boardCtx = boardCanvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
const liveCtx = liveCanvas.getContext("2d", { desynchronized: true }) as CanvasRenderingContext2D;
const toast = document.getElementById("toast") as HTMLElement;
const selectionActions = document.getElementById("selection-actions") as HTMLElement;
const noteColors = document.getElementById("note-colors") as HTMLElement;
const noteColorButtons: HTMLButtonElement[] = NOTE_COLORS.map((color, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "swatch";
  button.dataset.color = color;
  button.style.background = color;
  button.setAttribute("aria-label", "Note colour " + (index + 1));
  button.addEventListener("click", () => setNoteColor(color));
  noteColors.append(button);
  return button;
});

let width = 0;
let height = 0;
let dpr = 1;
let boardDirty = true;
let liveDirty = true;
let frameQueued = false;

function resize(): void {
  dpr = window.devicePixelRatio || 1;
  width = window.innerWidth;
  height = window.innerHeight;
  for (const canvas of [boardCanvas, liveCanvas]) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  redraw();
}

function queueFrame(): void {
  if (frameQueued) return;
  frameQueued = true;
  requestAnimationFrame(() => {
    frameQueued = false;
    if (boardDirty) {
      boardDirty = false;
      renderBoard(boardCtx, board, view, width, height, dpr, pictureSource);
    }
    if (liveDirty) {
      liveDirty = false;
      renderLive();
    }
  });
}

function redraw(): void {
  boardDirty = true;
  liveDirty = true;
  queueFrame();
}

function redrawLive(): void {
  liveDirty = true;
  queueFrame();
}

/** The frame around the selection, in screen pixels. */
function selectionFrame(): Box | null {
  if (selection.size === 0) return null;
  const box = boundsOfAll(activeLayer().objects.filter((object) => selection.has(object.id)));
  if (!box) return null;
  return {
    x0: (box.x0 - view.x) * view.zoom - SELECTION_PAD,
    y0: (box.y0 - view.y) * view.zoom - SELECTION_PAD,
    x1: (box.x1 - view.x) * view.zoom + SELECTION_PAD,
    y1: (box.y1 - view.y) * view.zoom + SELECTION_PAD,
  };
}

/** The live canvas sits on top and holds what is in progress: the stroke being drawn, the lasso, the eraser ring. */
function renderLive(): void {
  liveCtx.setTransform(1, 0, 0, 1, 0, 0);
  liveCtx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);

  drawRulers(liveCtx, rulers, view, width, height, dpr);

  if (gesture?.kind === "draw") {
    applyView(liveCtx, view, dpr);
    drawStroke(liveCtx, gesture.stroke);
  }

  if (gesture?.kind === "lasso" && gesture.path.length >= 4) {
    applyView(liveCtx, view, dpr);
    const path = gesture.path;
    liveCtx.beginPath();
    liveCtx.moveTo(path[0], path[1]);
    for (let i = 2; i < path.length; i += 2) liveCtx.lineTo(path[i], path[i + 1]);
    liveCtx.closePath();
    liveCtx.fillStyle = "rgba(31, 95, 214, 0.07)";
    liveCtx.fill();
    liveCtx.setLineDash([6 / view.zoom, 5 / view.zoom]);
    liveCtx.lineWidth = 1.5 / view.zoom;
    liveCtx.strokeStyle = SELECT_BLUE;
    liveCtx.stroke();
    liveCtx.setLineDash([]);
  }

  const frame = selectionFrame();
  if (frame) {
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.setLineDash([6, 4]);
    liveCtx.lineWidth = 1.5;
    liveCtx.strokeStyle = SELECT_BLUE;
    liveCtx.strokeRect(frame.x0, frame.y0, frame.x1 - frame.x0, frame.y1 - frame.y0);
    liveCtx.setLineDash([]);
    liveCtx.fillStyle = "#ffffff";
    for (const [x, y] of corners(frame)) {
      liveCtx.beginPath();
      liveCtx.rect(x - 5, y - 5, 10, 10);
      liveCtx.fill();
      liveCtx.stroke();
    }
  }
  placeSelectionActions(frame);

  if (gesture?.kind === "draw" && gesture.snap) {
    // Along a ruler, show how long the line is. Round the protractor, show the angle the pen is at.
    const points = gesture.stroke.points;
    const position = positionOnEdge(gesture.snap, points[points.length - 3], points[points.length - 2]);
    const text =
      gesture.snap.type === "arc"
        ? Math.round(position) + "°"
        : (Math.abs(position - gesture.snapStart) / UNITS_PER_CM).toFixed(1) + " cm";
    drawReadout(liveCtx, text, gesture.x, gesture.y - 36, dpr);
  }

  if (eraserRing) {
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.beginPath();
    liveCtx.arc(eraserRing.x, eraserRing.y, eraserRing.radius, 0, Math.PI * 2);
    liveCtx.fillStyle = "rgba(255, 255, 255, 0.6)";
    liveCtx.fill();
    liveCtx.lineWidth = 1.25;
    liveCtx.strokeStyle = "#5f6b7a";
    liveCtx.stroke();
  }
}

function corners(box: Box): [number, number][] {
  return [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
}

/** Keep the selection's buttons just above it, out of the way while it is being dragged. */
function placeSelectionActions(frame: Box | null): void {
  const show = frame !== null && gesture === null;
  selectionActions.hidden = !show;
  if (!show || !frame) return;
  // Colour choices appear when one sticky note is selected.
  const note = selectedNote();
  noteColors.hidden = note === null;
  for (const button of noteColorButtons) button.classList.toggle("active", button.dataset.color === note?.color);

  const boxWidth = selectionActions.offsetWidth;
  const boxHeight = selectionActions.offsetHeight;
  const left = Math.max(8, Math.min(width - boxWidth - 8, frame.x1 - boxWidth));
  let top = frame.y0 - boxHeight - 10;
  if (top < 8) top = Math.min(height - boxHeight - 90, frame.y1 + 10);
  selectionActions.style.left = left + "px";
  selectionActions.style.top = Math.max(8, top) + "px";
}

// ---- Toolbar ---------------------------------------------------------------

const toolbar = new Toolbar(document.getElementById("ui") as HTMLElement, {
  selectPen(index) {
    activePen = index;
    setTool("pen");
  },
  changePen(index, pen) {
    pens = pens.map((old, i) => (i === index ? pen : old));
    toolSettingsChanged();
  },
  selectEraser() {
    setTool("eraser");
  },
  setEraserMode(mode) {
    eraserMode = mode;
    toolSettingsChanged();
  },
  selectLasso() {
    setTool("lasso");
  },
  addNote,
  toggleRuler,
  selectLayer(id) {
    activeId = id;
    selection = new Set();
    refreshToolbar();
    redrawLive();
    scheduleAutosave();
  },
  addLayer,
  renameLayer(id, name) {
    changeLayers(board.layers.map((layer) => (layer.id === id ? { ...layer, name } : layer)));
  },
  deleteLayer,
  moveLayer,
  toggleLayerVisible(id) {
    changeLayers(board.layers.map((layer) => (layer.id === id ? { ...layer, visible: !layer.visible } : layer)));
  },
  toggleLayerLocked(id) {
    changeLayers(board.layers.map((layer) => (layer.id === id ? { ...layer, locked: !layer.locked } : layer)));
  },
  undo,
  redo,
  resetZoom() {
    view.zoomAt(width / 2, height / 2, 1 / view.zoom);
    viewChanged();
  },
  newBoard() {
    // Clearing is one undo step, so a slip is easy to take back.
    forgetCurrentFile();
    const empty = board.layers.length === 1 && board.layers[0].objects.length === 0;
    if (!empty) {
      const fresh = newLayer("Layer 1");
      activeIdAfterChange = fresh.id;
      changeLayers([fresh]);
    }
    showToast("New board");
  },
  openBoard() {
    void openBoard();
  },
  saveBoard() {
    void saveBoard();
  },
});

function refreshToolbar(): void {
  toolbar.update({
    pens,
    activePen,
    tool,
    eraserMode,
    layers: board.layers.map(({ id, name, visible, locked }) => ({ id, name, visible, locked })),
    activeLayerId: activeLayer().id,
    rulers: {
      long: rulers.some((ruler) => ruler.kind === "long"),
      short: rulers.some((ruler) => ruler.kind === "short"),
      protractor: rulers.some((ruler) => ruler.kind === "protractor"),
    },
    zoom: view.zoom,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
  });
  liveCanvas.style.cursor = tool === "eraser" ? "none" : "crosshair";
}

function setTool(next: Tool): void {
  tool = next;
  if (tool !== "lasso") selection = new Set();
  toolSettingsChanged();
}

function toolSettingsChanged(): void {
  savePenSettings({ pens, activePen, eraserMode });
  if (tool !== "eraser") eraserRing = null;
  refreshToolbar();
  redrawLive();
}

let toastTimer = 0;
function showToast(message: string): void {
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 2600);
}

// ---- Changes, undo, autosave -----------------------------------------------

// The board is written to browser storage as soon as it changes, one write at
// a time. Panning and zooming only move the view, so those wait for a pause.
let autosaveTimer = 0;
let saving = false;
let saveAgain = false;

function pictureBlobs(): Pictures {
  const blobs: Pictures = new Map();
  for (const path of picturesUsed(board)) {
    const picture = pictures.get(path);
    if (picture) blobs.set(path, picture.blob);
  }
  return blobs;
}

function writeAutosave(): void {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  if (saving) {
    saveAgain = true;
    return;
  }
  saving = true;
  saveAutosave({
    board,
    view: { x: view.x, y: view.y, zoom: view.zoom },
    activeLayerId: activeId,
  })
    .catch(() => {
      // Browser storage can be unavailable. Saving to a file still works.
    })
    .finally(() => {
      saving = false;
      if (saveAgain) {
        saveAgain = false;
        writeAutosave();
      }
    });
}
function scheduleAutosave(): void {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(writeAutosave, 250);
}
// Closing or reloading the tab must not lose the last few strokes.
function flushAutosave(): void {
  if (autosaveTimer) writeAutosave();
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushAutosave();
});
window.addEventListener("pagehide", flushAutosave);

function viewChanged(): void {
  refreshToolbar();
  redraw();
  scheduleAutosave();
}

/** Record `before` as an undo step for the board as it is now. */
function record(before: Snapshot): void {
  undoStack.push(before);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack.length = 0;
  refreshToolbar();
  writeAutosave();
}

/** Set by a change that also moves the active layer, such as adding one. */
let activeIdAfterChange: string | null = null;

/** Replace the layer list as one undo step. */
function changeLayers(layers: Layer[]): void {
  const before = snapshot();
  board.layers = layers;
  if (activeIdAfterChange) activeId = activeIdAfterChange;
  activeIdAfterChange = null;
  activeId = activeLayer().id;
  selection = new Set();
  record(before);
  redraw();
}

function restore(state: Snapshot): void {
  board.layers = state.layers;
  activeId = state.activeId;
  activeId = activeLayer().id;
  selection = new Set();
  refreshToolbar();
  redraw();
  writeAutosave();
}

function undo(): void {
  const previous = undoStack.pop();
  if (!previous) return;
  redoStack.push(snapshot());
  restore(previous);
}

function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(snapshot());
  restore(next);
}

// ---- Layers ----------------------------------------------------------------

function addLayer(): void {
  // "Layer N" with the first number that is not taken.
  const names = new Set(board.layers.map((layer) => layer.name));
  let number = board.layers.length + 1;
  while (names.has("Layer " + number)) number += 1;
  const layer = newLayer("Layer " + number);
  const index = board.layers.findIndex((item) => item.id === activeLayer().id);
  const layers = board.layers.slice();
  layers.splice(index + 1, 0, layer);
  activeIdAfterChange = layer.id;
  changeLayers(layers);
}

function deleteLayer(id: string): void {
  if (board.layers.length === 1) return;
  const index = board.layers.findIndex((layer) => layer.id === id);
  if (index < 0) return;
  const layers = board.layers.filter((layer) => layer.id !== id);
  if (id === activeId) activeIdAfterChange = layers[Math.max(0, index - 1)].id;
  changeLayers(layers);
}

function moveLayer(id: string, direction: 1 | -1): void {
  const index = board.layers.findIndex((layer) => layer.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= board.layers.length) return;
  const layers = board.layers.slice();
  [layers[index], layers[target]] = [layers[target], layers[index]];
  changeLayers(layers);
}

// ---- Board files and pictures ----------------------------------------------

async function loadPictures(blobs: Iterable<[string, Blob]>): Promise<void> {
  for (const [path, blob] of blobs) {
    try {
      pictures.set(path, { blob, bitmap: await createImageBitmap(blob) });
    } catch {
      // A picture that cannot be read shows as a grey box.
    }
  }
  redraw();
}

async function saveBoard(): Promise<void> {
  try {
    const name = await saveBoardFile(board, pictureBlobs());
    if (name) showToast("Saved " + name);
  } catch (error) {
    showToast("Could not save: " + (error instanceof Error ? error.message : "unknown error"));
  }
}

async function openBoard(): Promise<void> {
  try {
    const result = await openBoardFile();
    if (!result) return;
    board = result.board;
    activeId = board.layers[board.layers.length - 1].id;
    selection = new Set();
    undoStack.length = 0;
    redoStack.length = 0;
    pictures.clear();
    view.set(0, 0, 1);
    viewChanged();
    writeAutosave();
    showToast("Opened " + result.name);
    void savePictures(result.pictures).catch(() => {});
    await loadPictures(result.pictures);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not open that file.");
  }
}

/** Put a pasted picture in the middle of the screen, selected, ready to be moved or resized. */
async function addPicture(blob: Blob): Promise<void> {
  if (!canChangeLayer()) return;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    showToast("That picture could not be read.");
    return;
  }
  const id = newId();
  const src = `images/${id}.${pictureExtension(blob.type)}`;
  pictures.set(src, { blob, bitmap });
  void savePictures(new Map([[src, blob]])).catch(() => {
    // Browser storage can be unavailable. The picture is still saved with the board file.
  });

  // Its own size on screen, but never more than 60% of the window.
  const fit = Math.min(1, (width * 0.6) / bitmap.width, (height * 0.6) / bitmap.height);
  const pictureWidth = (bitmap.width * fit) / view.zoom;
  const pictureHeight = (bitmap.height * fit) / view.zoom;
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  const image: ImageObject = {
    type: "image",
    id,
    x: centreX - pictureWidth / 2,
    y: centreY - pictureHeight / 2,
    width: pictureWidth,
    height: pictureHeight,
    src,
  };

  const before = snapshot();
  setActiveObjects([...activeLayer().objects, image]);
  tool = "lasso";
  selection = new Set([id]);
  eraserRing = null;
  record(before);
  redraw();
}

/** Add something new to the active layer in the middle of the screen, selected, ready to be moved or resized. */
function addSelected(make: (centreX: number, centreY: number) => BoardObject): void {
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  const object = make(centreX, centreY);
  const before = snapshot();
  setActiveObjects([...activeLayer().objects, object]);
  tool = "lasso";
  selection = new Set([object.id]);
  eraserRing = null;
  record(before);
  redraw();
}

function addNote(): void {
  if (!canChangeLayer()) return;
  const size = NOTE_SIZE / view.zoom;
  addSelected((centreX, centreY) => ({
    type: "note",
    id: newId(),
    x: centreX - size / 2,
    y: centreY - size / 2,
    width: size,
    height: size,
    color: noteColor,
    objects: [],
  }));
}

/** Put pasted text on the board as a text box. Long lines wrap. */
function addText(pasted: string): void {
  const value = pasted.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").trim().slice(0, TEXT_MAX_LENGTH);
  if (value === "" || !canChangeLayer()) return;
  const size = TEXT_SIZE / view.zoom;
  addSelected((centreX, centreY) => {
    // Start as wide as allowed, then shrink the box to the longest line.
    const text: TextObject = {
      type: "text",
      id: newId(),
      x: 0,
      y: 0,
      width: Math.min(TEXT_MAX_WIDTH, width - 48) / view.zoom,
      size,
      color: TEXT_COLOR,
      text: value,
    };
    const lines = layoutText(text).lines;
    const widest = Math.max(...lines.map((line) => measureLine(line, size)));
    const fitted: TextObject = { ...text, width: Math.min(text.width, widest + size * 0.2) };
    const box = bounds(fitted);
    return { ...fitted, x: centreX - (box.x1 - box.x0) / 2, y: centreY - (box.y1 - box.y0) / 2 };
  });
}

window.addEventListener("paste", (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
  const data = event.clipboardData;
  if (!data) return;
  // A picture wins over text: copying from some apps puts both on the clipboard.
  for (const item of data.items) {
    if (!item.type.startsWith("image/")) continue;
    const file = item.getAsFile();
    if (!file) continue;
    event.preventDefault();
    void addPicture(file);
    return;
  }
  const text = data.getData("text/plain");
  if (text.trim() !== "") {
    event.preventDefault();
    addText(text);
  }
});

// ---- Erasing ---------------------------------------------------------------

/**
 * Erase strokes from a list at one point. Returns the new list, or null when
 * nothing was touched. Anything that is not a stroke is left alone.
 */
function eraseFrom<T extends BoardObject>(objects: T[], cx: number, cy: number, radius: number, mode: EraserMode): T[] | null {
  let result: T[] | null = null;

  for (let i = 0; i < objects.length; i++) {
    const object = objects[i];
    const box = bounds(object);
    if (
      object.type !== "stroke" ||
      cx < box.x0 - radius ||
      cx > box.x1 + radius ||
      cy < box.y0 - radius ||
      cy > box.y1 + radius
    ) {
      result?.push(object);
      continue;
    }

    if (mode === "stroke") {
      if (hitsStroke(object.points, cx, cy, radius + maxWidth(object.width) / 2)) {
        result ??= objects.slice(0, i);
      } else {
        result?.push(object);
      }
      continue;
    }

    // A dot has no length to cut, so the eraser has to reach its edge.
    const isDot = object.points.length === 3;
    const reach = isDot ? radius + widthAt(object.width, object.points[2]) / 2 : radius;
    const pieces = eraseCircle(object.points, cx, cy, reach);
    if (!pieces) {
      result?.push(object);
      continue;
    }
    result ??= objects.slice(0, i);
    for (const points of pieces) result.push({ ...object, id: newId(), points });
  }
  return result;
}

/** The front-most sticky note on the active layer under a canvas point. */
function noteAt(cx: number, cy: number): NoteObject | null {
  const objects = activeLayer().objects;
  for (let i = objects.length - 1; i >= 0; i--) {
    const object = objects[i];
    if (object.type !== "note") continue;
    if (cx >= object.x && cx <= object.x + object.width && cy >= object.y && cy <= object.y + object.height) return object;
  }
  return null;
}

/**
 * Erase at one canvas point. Returns true when something was removed. Over a
 * sticky note the eraser works on the note's ink; the layer under it is covered.
 */
function eraseAt(cx: number, cy: number, radius: number, mode: EraserMode): boolean {
  const objects = activeLayer().objects;
  const note = noteAt(cx, cy);
  if (note) {
    const ink = eraseFrom(note.objects, cx - note.x, cy - note.y, radius, mode);
    if (!ink) return false;
    setActiveObjects(objects.map((object) => (object === note ? { ...note, objects: ink } : object)));
    return true;
  }
  const result = eraseFrom(objects, cx, cy, radius, mode);
  if (!result) return false;
  setActiveObjects(result);
  return true;
}

/** Erase along the eraser's path from one screen point to the next, leaving no gaps. */
function eraseAlong(fromX: number, fromY: number, toX: number, toY: number, mode: EraserMode): void {
  const screenRadius = ERASER_RADIUS[mode];
  const radius = screenRadius / view.zoom;
  const steps = Math.max(1, Math.ceil(Math.hypot(toX - fromX, toY - fromY) / (screenRadius * 0.5)));
  let changed = false;
  for (let step = 1; step <= steps; step++) {
    const t = step / steps;
    const [cx, cy] = view.toCanvas(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
    if (eraseAt(cx, cy, radius, mode)) changed = true;
  }
  if (changed) boardDirty = true;
}

// ---- Selecting -------------------------------------------------------------

/** The front-most object on the active layer under a canvas point, for a tap with the lasso. */
function objectAt(cx: number, cy: number): BoardObject | null {
  const objects = drawOrder(activeLayer().objects);
  const slack = 6 / view.zoom;
  for (let i = objects.length - 1; i >= 0; i--) {
    const object = objects[i];
    const box = bounds(object);
    if (cx < box.x0 - slack || cx > box.x1 + slack || cy < box.y0 - slack || cy > box.y1 + slack) continue;
    if (object.type !== "stroke") return object;
    if (hitsStroke(object.points, cx, cy, slack + maxWidth(object.width) / 2)) return object;
  }
  return null;
}

/**
 * Add a finished stroke to the active layer. Where it runs over a sticky note
 * it is cut at the note's edge and that part is given to the note, so it
 * moves with the note. The front-most note under the line gets it.
 */
function placeStroke(stroke: Stroke): BoardObject[] {
  const objects = activeLayer().objects;
  const notes = objects.filter((object): object is NoteObject => object.type === "note").reverse();
  if (notes.length === 0) return [...objects, stroke];

  let loose: number[][] = [stroke.points];
  const onNotes = new Map<NoteObject, Stroke[]>();
  for (const note of notes) {
    const remaining: number[][] = [];
    for (const points of loose) {
      const cut = splitByRect(points, note.x, note.y, note.x + note.width, note.y + note.height);
      remaining.push(...cut.outside);
      for (const piece of cut.inside) {
        for (let i = 0; i < piece.length; i += 3) {
          piece[i] = round(piece[i] - note.x);
          piece[i + 1] = round(piece[i + 1] - note.y);
        }
        const ink = onNotes.get(note) ?? [];
        ink.push({ ...stroke, id: newId(), points: piece });
        onNotes.set(note, ink);
      }
    }
    loose = remaining;
  }
  if (onNotes.size === 0) return [...objects, stroke];

  const result: BoardObject[] = objects.map((object) => {
    const ink = object.type === "note" ? onNotes.get(object) : undefined;
    return ink && object.type === "note" ? { ...object, objects: [...object.objects, ...ink] } : object;
  });
  for (const points of loose) result.push({ ...stroke, id: newId(), points });
  return result;
}

/** The sticky note that is selected on its own, if there is one. */
function selectedNote(): NoteObject | null {
  if (selection.size !== 1) return null;
  const object = activeLayer().objects.find((item) => selection.has(item.id));
  return object?.type === "note" ? object : null;
}

function setNoteColor(color: string): void {
  noteColor = color;
  const note = selectedNote();
  if (!note || note.color === color || !canChangeLayer()) return;
  const before = snapshot();
  setActiveObjects(activeLayer().objects.map((object) => (object === note ? { ...note, color } : object)));
  record(before);
  redraw();
}

function deleteSelection(): void {
  if (selection.size === 0 || !canChangeLayer()) return;
  const before = snapshot();
  setActiveObjects(activeLayer().objects.filter((object) => !selection.has(object.id)));
  selection = new Set();
  record(before);
  redraw();
}

document.getElementById("delete-selection")?.addEventListener("click", deleteSelection);

// ---- Rulers and the protractor ---------------------------------------------

/** Put a tool on the screen, or take it away if it is already out. */
function toggleRuler(kind: RulerKind): void {
  const index = rulers.findIndex((ruler) => ruler.kind === kind);
  if (index >= 0) {
    rulers.splice(index, 1);
  } else {
    // Each tool lands at its own height so they do not start on top of one another.
    const offset = { long: 0, short: -150, protractor: 170 }[kind];
    const [x, y] = view.toCanvas(width / 2, height / 2 + offset);
    rulers.push({ kind, x, y, angle: 0 });
  }
  refreshToolbar();
  redrawLive();
}

/** The front-most tool whose body is under a screen point. */
function rulerAt(clientX: number, clientY: number): Ruler | null {
  const [x, y] = view.toCanvas(clientX, clientY);
  for (let i = rulers.length - 1; i >= 0; i--) {
    if (contains(rulers[i], x, y, view.zoom)) return rulers[i];
  }
  return null;
}

function handlesFor(ruler: Ruler) {
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  return handlesOf(ruler, view.zoom, centreX, centreY);
}

/** The move or turn handle under a screen point, if there is one. */
function handleAt(clientX: number, clientY: number): { ruler: Ruler; part: "grip" | "turn" } | null {
  const [x, y] = view.toCanvas(clientX, clientY);
  const grab = HANDLE_GRAB / view.zoom;
  for (let i = rulers.length - 1; i >= 0; i--) {
    const handles = handlesFor(rulers[i]);
    if (Math.hypot(x - handles.turn[0], y - handles.turn[1]) <= grab) return { ruler: rulers[i], part: "turn" };
    if (Math.hypot(x - handles.grip[0], y - handles.grip[1]) <= grab) return { ruler: rulers[i], part: "grip" };
  }
  return null;
}

/** Settle a tool on a whole number of degrees, so the angle shown is the angle it is at. */
function settleAngle(ruler: Ruler): void {
  const [pivotX, pivotY] = handlesFor(ruler).pivot;
  rotateAbout(ruler, pivotX, pivotY, Math.round(ruler.angle / DEGREE) * DEGREE);
}

// ---- Pointer input ---------------------------------------------------------
// Pen and mouse draw. Fingers pan and zoom.

type Gesture =
  /** `snap` is the ruler edge the stroke follows, and `snapStart` where on that edge it began. x, y: the pen on screen. */
  | { kind: "draw"; pointerId: number; stroke: Stroke; isPen: boolean; snap: Edge | null; snapStart: number; x: number; y: number }
  | { kind: "ruler-move"; pointerId: number; ruler: Ruler; x: number; y: number }
  /** The tool turns about the pivot. `offset` is the angle between the pen and the tool when it was grabbed. */
  | { kind: "ruler-turn"; pointerId: number; ruler: Ruler; pivotX: number; pivotY: number; offset: number }
  | { kind: "erase"; pointerId: number; mode: EraserMode; before: Snapshot; x: number; y: number }
  | { kind: "pan"; pointerId: number; x: number; y: number }
  /** `path` is the loop so far, flat x, y in canvas units. */
  | { kind: "lasso"; pointerId: number; path: number[]; startX: number; startY: number; far: boolean }
  | { kind: "move"; pointerId: number; before: Snapshot; base: BoardObject[]; startX: number; startY: number; moved: boolean }
  | {
      kind: "scale";
      pointerId: number;
      before: Snapshot;
      base: BoardObject[];
      anchorX: number;
      anchorY: number;
      startDistance: number;
      moved: boolean;
    };

let gesture: Gesture | null = null;
let eraserRing: { x: number; y: number; radius: number } | null = null;
let spaceDown = false;
const fingers = new Map<number, { x: number; y: number }>();
/** Fingers that landed on a ruler. They move and turn that ruler and leave the view alone. */
const rulerFingers = new Map<number, { ruler: Ruler; x: number; y: number }>();

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pressureOf(event: PointerEvent): number {
  // A mouse has no pressure. 0.5 draws the pen's own thickness.
  if (event.pointerType !== "pen") return 0.5;
  return Math.max(0.02, Math.min(1, event.pressure));
}

function addPoint(stroke: Stroke, event: PointerEvent, isPen: boolean, snap: Edge | null): void {
  let [x, y] = view.toCanvas(event.clientX, event.clientY);
  if (snap) [x, y] = snapToEdge(snap, x, y);
  const points = stroke.points;
  const last = points.length - 3;
  let pressure = pressureOf(event);
  if (isPen) pressure = points[last + 2] * 0.6 + pressure * 0.4; // steady the pressure a little
  // Skip points that land almost on top of the last one.
  const minStep = 0.6 / view.zoom;
  if (Math.hypot(x - points[last], y - points[last + 1]) < minStep) return;
  points.push(round(x), round(y), round(pressure));
}

function isPenEraser(event: PointerEvent): boolean {
  // The eraser end of a pen reports button 5 (bit 32 in `buttons`).
  return event.pointerType === "pen" && (event.button === 5 || (event.buttons & 32) !== 0);
}

/** Start a lasso gesture: resize from a corner, move from inside the frame, or draw a new loop. */
function startLasso(event: PointerEvent): void {
  const [cx, cy] = view.toCanvas(event.clientX, event.clientY);
  const frame = selectionFrame();

  if (frame) {
    const base = activeLayer().objects;
    const frameCorners = corners(frame);
    for (let i = 0; i < 4; i++) {
      const [hx, hy] = frameCorners[i];
      if (Math.hypot(event.clientX - hx, event.clientY - hy) > HANDLE_REACH) continue;
      // Resize about the opposite corner of the objects themselves.
      const box = boundsOfAll(base.filter((object) => selection.has(object.id))) as Box;
      const opposite = corners(box)[(i + 2) % 4];
      gesture = {
        kind: "scale",
        pointerId: event.pointerId,
        before: snapshot(),
        base,
        anchorX: opposite[0],
        anchorY: opposite[1],
        startDistance: Math.max(1e-6, Math.hypot(cx - opposite[0], cy - opposite[1])),
        moved: false,
      };
      redrawLive();
      return;
    }
    const inside =
      event.clientX >= frame.x0 && event.clientX <= frame.x1 && event.clientY >= frame.y0 && event.clientY <= frame.y1;
    if (inside) {
      gesture = { kind: "move", pointerId: event.pointerId, before: snapshot(), base, startX: cx, startY: cy, moved: false };
      redrawLive();
      return;
    }
  }

  selection = new Set();
  gesture = {
    kind: "lasso",
    pointerId: event.pointerId,
    path: [cx, cy],
    startX: event.clientX,
    startY: event.clientY,
    far: false,
  };
  redrawLive();
}

function onPointerDown(event: PointerEvent): void {
  toolbar.closePopovers();
  liveCanvas.setPointerCapture(event.pointerId);

  if (event.pointerType === "touch") {
    // A palm landing while the pen is writing must not move the view.
    if (gesture) return;
    const ruler = rulerAt(event.clientX, event.clientY);
    if (ruler) rulerFingers.set(event.pointerId, { ruler, x: event.clientX, y: event.clientY });
    else fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    return;
  }
  if (gesture) return;

  // A ruler's handles work with any tool selected and on any layer.
  const handle = event.button === 0 && !spaceDown ? handleAt(event.clientX, event.clientY) : null;
  if (handle) {
    const [x, y] = view.toCanvas(event.clientX, event.clientY);
    if (handle.part === "grip") {
      gesture = { kind: "ruler-move", pointerId: event.pointerId, ruler: handle.ruler, x, y };
    } else {
      const [pivotX, pivotY] = handlesFor(handle.ruler).pivot;
      gesture = {
        kind: "ruler-turn",
        pointerId: event.pointerId,
        ruler: handle.ruler,
        pivotX,
        pivotY,
        offset: Math.atan2(y - pivotY, x - pivotX) - handle.ruler.angle,
      };
    }
    return;
  }

  if (event.pointerType === "mouse" && (event.button === 1 || (event.button === 0 && spaceDown))) {
    gesture = { kind: "pan", pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    liveCanvas.style.cursor = "grabbing";
    event.preventDefault();
    return;
  }

  const penEraser = isPenEraser(event);
  if (!penEraser && event.button !== 0) return;
  fingers.clear();
  if (!canChangeLayer()) return;

  if (penEraser || tool === "eraser") {
    const mode: EraserMode = penEraser ? "partial" : eraserMode;
    selection = new Set();
    gesture = { kind: "erase", pointerId: event.pointerId, mode, before: snapshot(), x: event.clientX, y: event.clientY };
    eraserRing = { x: event.clientX, y: event.clientY, radius: ERASER_RADIUS[mode] };
    eraseAlong(event.clientX, event.clientY, event.clientX, event.clientY, mode);
    redraw();
    return;
  }

  if (tool === "lasso") {
    startLasso(event);
    return;
  }

  const pen = pens[activePen];
  let [x, y] = view.toCanvas(event.clientX, event.clientY);
  // Starting on or beside a ruler makes the whole stroke follow that edge.
  const snap = findSnap(rulers, x, y, view.zoom, SNAP_REACH / view.zoom);
  if (snap) [x, y] = snapToEdge(snap, x, y);
  const stroke: Stroke = {
    type: "stroke",
    id: newId(),
    color: pen.color,
    width: pen.width,
    points: [round(x), round(y), round(pressureOf(event))],
  };
  gesture = {
    kind: "draw",
    pointerId: event.pointerId,
    stroke,
    isPen: event.pointerType === "pen",
    snap,
    snapStart: snap ? positionOnEdge(snap, x, y) : 0,
    x: event.clientX,
    y: event.clientY,
  };
  redrawLive();
}

/** One finger slides a ruler. Two fingers on it slide and turn it. */
function onRulerFingerMove(event: PointerEvent): void {
  const finger = rulerFingers.get(event.pointerId);
  if (!finger) return;
  const ruler = finger.ruler;
  const next = { x: event.clientX, y: event.clientY };
  let other: { x: number; y: number } | null = null;
  for (const [id, item] of rulerFingers) {
    if (id !== event.pointerId && item.ruler === ruler) {
      other = item;
      break;
    }
  }

  if (!other) {
    ruler.x += (next.x - finger.x) / view.zoom;
    ruler.y += (next.y - finger.y) / view.zoom;
  } else {
    const oldMidX = (finger.x + other.x) / 2;
    const oldMidY = (finger.y + other.y) / 2;
    const newMidX = (next.x + other.x) / 2;
    const newMidY = (next.y + other.y) / 2;
    ruler.x += (newMidX - oldMidX) / view.zoom;
    ruler.y += (newMidY - oldMidY) / view.zoom;
    const turn = Math.atan2(next.y - other.y, next.x - other.x) - Math.atan2(finger.y - other.y, finger.x - other.x);
    const [pivotX, pivotY] = view.toCanvas(newMidX, newMidY);
    rotateAbout(ruler, pivotX, pivotY, ruler.angle + turn);
  }
  finger.x = next.x;
  finger.y = next.y;
  redrawLive();
}

function onFingerMove(event: PointerEvent): void {
  if (rulerFingers.has(event.pointerId)) {
    onRulerFingerMove(event);
    return;
  }
  const finger = fingers.get(event.pointerId);
  if (!finger) return;
  const next = { x: event.clientX, y: event.clientY };

  if (fingers.size === 1) {
    view.panBy(next.x - finger.x, next.y - finger.y);
  } else {
    // Two fingers: follow the midpoint and scale by how far apart they are.
    let other = finger;
    for (const [id, position] of fingers) {
      if (id !== event.pointerId) {
        other = position;
        break;
      }
    }
    const oldMidX = (finger.x + other.x) / 2;
    const oldMidY = (finger.y + other.y) / 2;
    const newMidX = (next.x + other.x) / 2;
    const newMidY = (next.y + other.y) / 2;
    const oldSpread = Math.hypot(finger.x - other.x, finger.y - other.y);
    const newSpread = Math.hypot(next.x - other.x, next.y - other.y);
    view.panBy(newMidX - oldMidX, newMidY - oldMidY);
    if (oldSpread > 0 && newSpread > 0) view.zoomAt(newMidX, newMidY, newSpread / oldSpread);
  }

  fingers.set(event.pointerId, next);
  viewChanged();
}

/** Show the selected objects moved or resized from where they were when the drag began. */
function transformSelection(base: BoardObject[], change: (object: BoardObject) => BoardObject): void {
  setActiveObjects(base.map((object) => (selection.has(object.id) ? change(object) : object)));
  redraw();
}

function onPointerMove(event: PointerEvent): void {
  if (event.pointerType === "touch") {
    onFingerMove(event);
    return;
  }

  if (!gesture) {
    // Show where the eraser would land.
    if (tool === "eraser" || isPenEraser(event)) {
      const mode: EraserMode = isPenEraser(event) ? "partial" : eraserMode;
      eraserRing = { x: event.clientX, y: event.clientY, radius: ERASER_RADIUS[mode] };
      redrawLive();
    } else if (eraserRing) {
      eraserRing = null;
      redrawLive();
    }
    return;
  }
  if (gesture.pointerId !== event.pointerId) return;

  // The browser groups fast pen movement into one event. Use every sample.
  const coalesced = event.getCoalescedEvents?.() ?? [];
  const samples = coalesced.length > 0 ? coalesced : [event];
  const [cx, cy] = view.toCanvas(event.clientX, event.clientY);

  switch (gesture.kind) {
    case "draw":
      for (const sample of samples) addPoint(gesture.stroke, sample, gesture.isPen, gesture.snap);
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      redrawLive();
      break;
    case "ruler-move":
      gesture.ruler.x += cx - gesture.x;
      gesture.ruler.y += cy - gesture.y;
      gesture.x = cx;
      gesture.y = cy;
      redrawLive();
      break;
    case "ruler-turn": {
      // Turn in whole degrees, so the angle shown is exact.
      const angle = Math.atan2(cy - gesture.pivotY, cx - gesture.pivotX) - gesture.offset;
      rotateAbout(gesture.ruler, gesture.pivotX, gesture.pivotY, Math.round(angle / DEGREE) * DEGREE);
      redrawLive();
      break;
    }
    case "erase":
      for (const sample of samples) {
        eraseAlong(gesture.x, gesture.y, sample.clientX, sample.clientY, gesture.mode);
        gesture.x = sample.clientX;
        gesture.y = sample.clientY;
      }
      eraserRing = { x: event.clientX, y: event.clientY, radius: ERASER_RADIUS[gesture.mode] };
      redrawLive();
      break;
    case "pan":
      view.panBy(event.clientX - gesture.x, event.clientY - gesture.y);
      gesture.x = event.clientX;
      gesture.y = event.clientY;
      viewChanged();
      break;
    case "lasso":
      for (const sample of samples) {
        const [x, y] = view.toCanvas(sample.clientX, sample.clientY);
        gesture.path.push(x, y);
      }
      if (Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > 6) gesture.far = true;
      redrawLive();
      break;
    case "move": {
      const dx = cx - gesture.startX;
      const dy = cy - gesture.startY;
      gesture.moved = true;
      transformSelection(gesture.base, (object) => translateObject(object, dx, dy));
      break;
    }
    case "scale": {
      const { anchorX, anchorY } = gesture;
      const factor = Math.max(0.05, Math.hypot(cx - anchorX, cy - anchorY) / gesture.startDistance);
      gesture.moved = true;
      transformSelection(gesture.base, (object) => scaleObject(object, anchorX, anchorY, factor));
      break;
    }
  }
}

function onPointerUp(event: PointerEvent): void {
  if (event.pointerType === "touch") {
    fingers.delete(event.pointerId);
    const finger = rulerFingers.get(event.pointerId);
    if (finger) {
      rulerFingers.delete(event.pointerId);
      const stillHeld = [...rulerFingers.values()].some((item) => item.ruler === finger.ruler);
      if (!stillHeld && rulers.includes(finger.ruler)) {
        settleAngle(finger.ruler);
        redrawLive();
      }
    }
    return;
  }
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  const finished = gesture;
  gesture = null;

  switch (finished.kind) {
    case "draw": {
      const before = snapshot();
      const hadNotes = activeLayer().objects.some((object) => object.type === "note");
      setActiveObjects(placeStroke(finished.stroke));
      const front = board.layers.filter((layer) => layer.visible).pop();
      if (front?.id === activeLayer().id && !hadNotes) {
        // Ink the finished stroke onto the board and clear the live copy in one step.
        applyView(boardCtx, view, dpr);
        drawStroke(boardCtx, finished.stroke);
        redrawLive();
      } else {
        // The stroke belongs under another layer or a sticky note, so everything is drawn again in order.
        redraw();
      }
      record(before);
      break;
    }
    case "erase":
      if (board.layers !== finished.before.layers) record(finished.before);
      if (tool !== "eraser") eraserRing = null;
      redraw();
      break;
    case "pan":
      refreshToolbar();
      break;
    case "ruler-move":
    case "ruler-turn":
      redrawLive();
      break;
    case "lasso": {
      const objects = activeLayer().objects;
      if (finished.far) {
        selection = new Set(objects.filter((object) => lassoCatches(object, finished.path, bounds(object))).map((object) => object.id));
      } else {
        // A tap picks up the one thing under it.
        const hit = objectAt(finished.path[0], finished.path[1]);
        selection = new Set(hit ? [hit.id] : []);
      }
      redrawLive();
      break;
    }
    case "move":
    case "scale":
      if (finished.moved) record(finished.before);
      redraw();
      break;
  }
}

liveCanvas.addEventListener("pointerdown", onPointerDown);
liveCanvas.addEventListener("pointermove", onPointerMove);
liveCanvas.addEventListener("pointerup", onPointerUp);
liveCanvas.addEventListener("pointercancel", onPointerUp);
liveCanvas.addEventListener("pointerleave", () => {
  if (!gesture && eraserRing) {
    eraserRing = null;
    redrawLive();
  }
});
liveCanvas.addEventListener("contextmenu", (event) => event.preventDefault());

// Mouse wheel and touchpad: scroll pans, pinch or Ctrl+scroll zooms.
liveCanvas.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const ruler = event.ctrlKey || event.metaKey ? null : rulerAt(event.clientX, event.clientY);
    if (ruler) {
      // Scrolling over a ruler turns it a degree at a time.
      const [pivotX, pivotY] = handlesFor(ruler).pivot;
      const step = event.deltaY > 0 || event.deltaX > 0 ? 1 : -1;
      rotateAbout(ruler, pivotX, pivotY, (Math.round(ruler.angle / DEGREE) + step) * DEGREE);
      redrawLive();
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      view.zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * 0.01));
    } else {
      view.panBy(-event.deltaX, -event.deltaY);
    }
    viewChanged();
  },
  { passive: false },
);

// ---- Keyboard --------------------------------------------------------------

window.addEventListener("keydown", (event) => {
  const target = event.target as HTMLElement | null;
  if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
  const key = event.key.toLowerCase();

  if (event.ctrlKey || event.metaKey) {
    if (key === "z" && !event.shiftKey) undo();
    else if (key === "y" || (key === "z" && event.shiftKey)) redo();
    else if (key === "s") void saveBoard();
    else if (key === "o") void openBoard();
    else if (key === "0") {
      view.zoomAt(width / 2, height / 2, 1 / view.zoom);
      viewChanged();
    } else return; // Ctrl+V is left alone so the paste event fires.
    event.preventDefault();
    return;
  }

  if (key === " ") {
    spaceDown = true;
    event.preventDefault();
  } else if (key >= "1" && key <= "4") {
    activePen = Number(key) - 1;
    toolbar.closePopovers();
    setTool("pen");
  } else if (key === "e") {
    toolbar.closePopovers();
    setTool("eraser");
  } else if (key === "l") {
    toolbar.closePopovers();
    setTool("lasso");
  } else if (key === "n") {
    toolbar.closePopovers();
    addNote();
  } else if (key === "delete" || key === "backspace") {
    if (selection.size > 0) {
      deleteSelection();
      event.preventDefault();
    }
  } else if (key === "escape") {
    toolbar.closePopovers();
    if (selection.size > 0) {
      selection = new Set();
      redrawLive();
    }
  }
});
window.addEventListener("keyup", (event) => {
  if (event.key === " ") spaceDown = false;
});
window.addEventListener("blur", () => (spaceDown = false));
window.addEventListener("resize", resize);

// ---- Start -----------------------------------------------------------------

resize();
refreshToolbar();
void loadAutosave().then((autosave) => {
  // Do not replace anything drawn while the saved board was loading.
  if (!autosave || undoStack.length > 0 || gesture) return;
  board = autosave.board;
  activeId = autosave.activeLayerId ?? board.layers[board.layers.length - 1].id;
  activeId = activeLayer().id;
  view.set(autosave.view.x, autosave.view.y, autosave.view.zoom);
  refreshToolbar();
  redraw();
  void loadPictures(autosave.pictures);
});
