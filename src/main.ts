import { eraseCircle, hitsStroke } from "./erase.js";
import { applyView, bounds, drawStroke, maxWidth, renderBoard, widthAt } from "./render.js";
import {
  forgetCurrentFile,
  loadAutosave,
  loadPenSettings,
  openBoardFile,
  saveAutosave,
  saveBoardFile,
  savePenSettings,
} from "./store.js";
import { Toolbar } from "./toolbar.js";
import { newBoard, newId } from "./types.js";
import type { Board, BoardObject, EraserMode, PenSlot, Stroke, Tool } from "./types.js";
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

const saved = loadPenSettings();
let pens: PenSlot[] = saved?.pens ?? DEFAULT_PENS.map((pen) => ({ ...pen }));
let activePen = saved && saved.activePen >= 0 && saved.activePen < 4 ? saved.activePen : 0;
let eraserMode: EraserMode = saved?.eraserMode === "stroke" ? "stroke" : "partial";
let tool: Tool = "pen";

let board: Board = newBoard();
const view = new View();

/** The layer the pen writes on. There is one layer until the layers slice. */
const activeLayer = () => board.layers[board.layers.length - 1];

// Undo keeps earlier versions of the active layer's object list. Strokes are
// never changed in place, so each version shares its strokes with the others.
const undoStack: BoardObject[][] = [];
const redoStack: BoardObject[][] = [];

// ---- Canvases --------------------------------------------------------------

const boardCanvas = document.getElementById("board") as HTMLCanvasElement;
const liveCanvas = document.getElementById("live") as HTMLCanvasElement;
const boardCtx = boardCanvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
const liveCtx = liveCanvas.getContext("2d", { desynchronized: true }) as CanvasRenderingContext2D;
const toast = document.getElementById("toast") as HTMLElement;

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
      renderBoard(boardCtx, board, view, width, height, dpr);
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

/** The live canvas sits on top and holds only the stroke in progress and the eraser ring. */
function renderLive(): void {
  liveCtx.setTransform(1, 0, 0, 1, 0, 0);
  liveCtx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
  if (gesture?.kind === "draw") {
    applyView(liveCtx, view, dpr);
    drawStroke(liveCtx, gesture.stroke);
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

// ---- Toolbar ---------------------------------------------------------------

const toolbar = new Toolbar(document.getElementById("ui") as HTMLElement, {
  selectPen(index) {
    tool = "pen";
    activePen = index;
    penSettingsChanged();
  },
  changePen(index, pen) {
    pens = pens.map((old, i) => (i === index ? pen : old));
    penSettingsChanged();
  },
  selectEraser() {
    tool = "eraser";
    penSettingsChanged();
  },
  setEraserMode(mode) {
    eraserMode = mode;
    penSettingsChanged();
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
    if (activeLayer().objects.length > 0) replaceObjects([]);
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
    zoom: view.zoom,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
  });
  liveCanvas.style.cursor = tool === "eraser" ? "none" : "crosshair";
}

function penSettingsChanged(): void {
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
  toastTimer = window.setTimeout(() => (toast.hidden = true), 2200);
}

// ---- Changes, undo, autosave -----------------------------------------------

// The board is written to browser storage as soon as it changes, one write at
// a time. Panning and zooming only move the view, so those wait for a pause.
let autosaveTimer = 0;
let saving = false;
let saveAgain = false;
function writeAutosave(): void {
  window.clearTimeout(autosaveTimer);
  autosaveTimer = 0;
  if (saving) {
    saveAgain = true;
    return;
  }
  saving = true;
  saveAutosave({ board, view: { x: view.x, y: view.y, zoom: view.zoom } })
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

/** Record `before` as an undo step for the objects now on the active layer. */
function commit(before: BoardObject[]): void {
  undoStack.push(before);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack.length = 0;
  refreshToolbar();
  writeAutosave();
}

function replaceObjects(objects: BoardObject[]): void {
  const layer = activeLayer();
  const before = layer.objects;
  layer.objects = objects;
  commit(before);
  redraw();
}

function undo(): void {
  const previous = undoStack.pop();
  if (!previous) return;
  const layer = activeLayer();
  redoStack.push(layer.objects);
  layer.objects = previous;
  refreshToolbar();
  redraw();
  writeAutosave();
}

function redo(): void {
  const next = redoStack.pop();
  if (!next) return;
  const layer = activeLayer();
  undoStack.push(layer.objects);
  layer.objects = next;
  refreshToolbar();
  redraw();
  writeAutosave();
}

async function saveBoard(): Promise<void> {
  try {
    const name = await saveBoardFile(board);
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
    undoStack.length = 0;
    redoStack.length = 0;
    view.set(0, 0, 1);
    viewChanged();
    showToast("Opened " + result.name);
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not open that file.");
  }
}

// ---- Erasing ---------------------------------------------------------------

/** Erase at one canvas point. Returns true when something was removed. */
function eraseAt(cx: number, cy: number, radius: number, mode: EraserMode): boolean {
  const layer = activeLayer();
  const objects = layer.objects;
  let result: BoardObject[] | null = null;

  for (let i = 0; i < objects.length; i++) {
    const stroke = objects[i];
    const box = bounds(stroke);
    if (cx < box.x0 - radius || cx > box.x1 + radius || cy < box.y0 - radius || cy > box.y1 + radius) {
      result?.push(stroke);
      continue;
    }

    if (mode === "stroke") {
      if (hitsStroke(stroke.points, cx, cy, radius + maxWidth(stroke.width) / 2)) {
        result ??= objects.slice(0, i);
      } else {
        result?.push(stroke);
      }
      continue;
    }

    // A dot has no length to cut, so the eraser has to reach its edge.
    const isDot = stroke.points.length === 3;
    const reach = isDot ? radius + widthAt(stroke.width, stroke.points[2]) / 2 : radius;
    const pieces = eraseCircle(stroke.points, cx, cy, reach);
    if (!pieces) {
      result?.push(stroke);
      continue;
    }
    result ??= objects.slice(0, i);
    for (const points of pieces) result.push({ ...stroke, id: newId(), points });
  }

  if (!result) return false;
  layer.objects = result;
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

// ---- Pointer input ---------------------------------------------------------
// Pen and mouse draw. Fingers pan and zoom.

type Gesture =
  | { kind: "draw"; pointerId: number; stroke: Stroke; isPen: boolean }
  | { kind: "erase"; pointerId: number; mode: EraserMode; before: BoardObject[]; x: number; y: number }
  | { kind: "pan"; pointerId: number; x: number; y: number };

let gesture: Gesture | null = null;
let eraserRing: { x: number; y: number; radius: number } | null = null;
let spaceDown = false;
const fingers = new Map<number, { x: number; y: number }>();

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function pressureOf(event: PointerEvent): number {
  // A mouse has no pressure. 0.5 draws the pen's own thickness.
  if (event.pointerType !== "pen") return 0.5;
  return Math.max(0.02, Math.min(1, event.pressure));
}

function addPoint(stroke: Stroke, event: PointerEvent, isPen: boolean): void {
  const [x, y] = view.toCanvas(event.clientX, event.clientY);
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

function onPointerDown(event: PointerEvent): void {
  toolbar.closePopovers();
  liveCanvas.setPointerCapture(event.pointerId);

  if (event.pointerType === "touch") {
    // A palm landing while the pen is writing must not move the view.
    if (!gesture) fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    return;
  }
  if (gesture) return;

  if (event.pointerType === "mouse" && (event.button === 1 || (event.button === 0 && spaceDown))) {
    gesture = { kind: "pan", pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    liveCanvas.style.cursor = "grabbing";
    event.preventDefault();
    return;
  }

  const penEraser = isPenEraser(event);
  if (!penEraser && event.button !== 0) return;
  fingers.clear();

  if (penEraser || tool === "eraser") {
    const mode: EraserMode = penEraser ? "partial" : eraserMode;
    gesture = {
      kind: "erase",
      pointerId: event.pointerId,
      mode,
      before: activeLayer().objects,
      x: event.clientX,
      y: event.clientY,
    };
    eraserRing = { x: event.clientX, y: event.clientY, radius: ERASER_RADIUS[mode] };
    eraseAlong(event.clientX, event.clientY, event.clientX, event.clientY, mode);
    redraw();
    return;
  }

  const pen = pens[activePen];
  const [x, y] = view.toCanvas(event.clientX, event.clientY);
  const stroke: Stroke = {
    type: "stroke",
    id: newId(),
    color: pen.color,
    width: pen.width,
    points: [round(x), round(y), round(pressureOf(event))],
  };
  gesture = { kind: "draw", pointerId: event.pointerId, stroke, isPen: event.pointerType === "pen" };
  redrawLive();
}

function onFingerMove(event: PointerEvent): void {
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

  if (gesture.kind === "draw") {
    for (const sample of samples) addPoint(gesture.stroke, sample, gesture.isPen);
    redrawLive();
  } else if (gesture.kind === "erase") {
    for (const sample of samples) {
      eraseAlong(gesture.x, gesture.y, sample.clientX, sample.clientY, gesture.mode);
      gesture.x = sample.clientX;
      gesture.y = sample.clientY;
    }
    eraserRing = { x: event.clientX, y: event.clientY, radius: ERASER_RADIUS[gesture.mode] };
    redrawLive();
  } else {
    view.panBy(event.clientX - gesture.x, event.clientY - gesture.y);
    gesture.x = event.clientX;
    gesture.y = event.clientY;
    viewChanged();
  }
}

function onPointerUp(event: PointerEvent): void {
  if (event.pointerType === "touch") {
    fingers.delete(event.pointerId);
    return;
  }
  if (!gesture || gesture.pointerId !== event.pointerId) return;
  const finished = gesture;
  gesture = null;

  if (finished.kind === "draw") {
    const layer = activeLayer();
    const before = layer.objects;
    layer.objects = [...before, finished.stroke];
    // Ink the finished stroke onto the board and clear the live copy in one step.
    applyView(boardCtx, view, dpr);
    drawStroke(boardCtx, finished.stroke);
    commit(before);
    redrawLive();
  } else if (finished.kind === "erase") {
    if (activeLayer().objects !== finished.before) commit(finished.before);
    if (tool !== "eraser") eraserRing = null;
    redraw();
  } else {
    refreshToolbar();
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
    } else return;
    event.preventDefault();
    return;
  }

  if (key === " ") {
    spaceDown = true;
    event.preventDefault();
  } else if (key >= "1" && key <= "4") {
    tool = "pen";
    activePen = Number(key) - 1;
    toolbar.closePopovers();
    penSettingsChanged();
  } else if (key === "e") {
    tool = "eraser";
    toolbar.closePopovers();
    penSettingsChanged();
  } else if (key === "escape") {
    toolbar.closePopovers();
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
  view.set(autosave.view.x, autosave.view.y, autosave.view.zoom);
  refreshToolbar();
  redraw();
});
