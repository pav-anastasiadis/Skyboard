import { BLUEPRINT_INK, inkFor, newInfoPanel, paperFor, themeOf } from "./blueprint.js";
import type { Theme } from "./blueprint.js";
import { eraseCircle, hitsStroke } from "./erase.js";
import { boardToSvg } from "./export.js";
import { InfoPanelView } from "./info-panel.js";
import {
  applyView,
  bounds,
  drawOrder,
  drawStroke,
  layoutText,
  maxWidth,
  measureLine,
  PAPER,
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
  saveFile,
  savePenSettings,
  savePictures,
} from "./store.js";
import type { Pictures } from "./store.js";
import { drawReadout, drawRulers } from "./ruler-draw.js";
import { contains, findSnap, handlesOf, positionOnEdge, rotateAbout, snapToEdge, UNITS_PER_CM } from "./ruler-geometry.js";
import type { Edge, Ruler, RulerKind } from "./ruler-geometry.js";
import { splitByRect } from "./split.js";
import { continueList, INDENT, indentLines, outdentLines } from "./text-edit.js";
import type { TextEdit } from "./text-edit.js";
import { Toolbar } from "./toolbar.js";
import { lassoCatches, resizeText, scaleObject, setWrapWidth, translateObject } from "./transform.js";
import type { WrapSide } from "./transform.js";
import { newBoard, newId, newLayer } from "./types.js";
import type {
  Board,
  BoardObject,
  EraserMode,
  ImageObject,
  InfoPanel,
  Layer,
  NoteChild,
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
/** Pasted text: its size and widest line in screen pixels, and the most characters kept. */
const TEXT_SIZE = 18;
const TEXT_MAX_WIDTH = 480;
/** How wide a new typed text box is before it has any text, in screen pixels. */
const TEXT_TYPING_WIDTH = 320;
const TEXT_MAX_LENGTH = 20000;
/** How much one Ctrl+Shift+> makes a text box's font bigger. */
const TEXT_SIZE_STEP = 1.15;
/** The toolbar's pen buttons. */
const PEN_BUTTON = ".tool.pen";
const BIGGER_KEYS = [">", "."];
const SMALLER_KEYS = ["<", ","];
/** How close to a ruler's edge, in screen pixels, a stroke must start to follow it. */
const SNAP_REACH = 16;
/** How close to a ruler's handle, in screen pixels, a press must be to take hold of it. */
const HANDLE_GRAB = 18;
const DEGREE = Math.PI / 180;

const saved = loadPenSettings();
let pens: PenSlot[] = saved?.pens ?? DEFAULT_PENS.map((pen) => ({ ...pen }));
let activePen = saved && saved.activePen >= 0 && saved.activePen < 4 ? saved.activePen : 0;
let eraserMode: EraserMode = saved?.eraserMode === "stroke" ? "stroke" : "partial";
let highlighter: PenSlot = saved?.highlighter ?? { color: "#ffe14d", width: 20 };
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
  info: InfoPanel | undefined;
}
const undoStack: Snapshot[] = [];
const redoStack: Snapshot[] = [];
const snapshot = (): Snapshot => ({ layers: board.layers, activeId, info: board.info });

/** Lines drawn over the board, such as the lasso. Blue would be lost on a blueprint. */
const selectColor = (): string => (themeOf(board) === "blueprint" ? BLUEPRINT_INK : SELECT_BLUE);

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
const textColors = document.getElementById("text-colors") as HTMLElement;
const moveMenu = document.getElementById("move-to-layer") as HTMLSelectElement;
const textEditor = document.getElementById("text-editor") as HTMLTextAreaElement;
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
// One swatch for each pen. Its colour is the pen's, so it is set when the swatches are shown.
const textColorButtons: HTMLButtonElement[] = DEFAULT_PENS.map((_, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "swatch";
  button.setAttribute("aria-label", "Text colour of pen " + (index + 1));
  button.addEventListener("click", () => setTextColor(pens[index].color));
  textColors.append(button);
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

/** Something on the active layer, and the sticky note it is on if it is on one. */
interface Located {
  object: BoardObject;
  note: NoteObject | null;
}

/** Find an object on the active layer by its id, on the layer itself or on a sticky note. */
function locate(id: string): Located | null {
  for (const object of activeLayer().objects) {
    if (object.id === id) return { object, note: null };
    if (object.type !== "note") continue;
    const child = object.objects.find((item) => item.id === id);
    if (child) return { object: child, note: object };
  }
  return null;
}

/**
 * What the lasso has picked up. A selected note brings everything on it, so
 * things on a selected note are not listed again.
 */
function selectedItems(): Located[] {
  const items: Located[] = [];
  if (selection.size === 0) return items;
  for (const object of activeLayer().objects) {
    if (selection.has(object.id)) {
      items.push({ object, note: null });
    } else if (object.type === "note") {
      for (const child of object.objects) {
        if (selection.has(child.id)) items.push({ object: child, note: object });
      }
    }
  }
  return items;
}

/** The text box that is selected, when it is the only thing selected. */
function selectedText(): Located | null {
  const items = selectedItems();
  return items.length === 1 && items[0].object.type === "text" ? items[0] : null;
}

/** Every selected text box, on the layer or on a sticky note. */
function selectedTexts(): TextObject[] {
  const texts: TextObject[] = [];
  for (const { object } of selectedItems()) {
    if (object.type === "text") {
      texts.push(object);
    }
  }
  return texts;
}

/** An object's box in canvas units. Things on a note are measured from the note's corner. */
function canvasBounds(item: Located): Box {
  const box = bounds(item.object);
  if (!item.note) return box;
  const { x, y } = item.note;
  return { x0: box.x0 + x, y0: box.y0 + y, x1: box.x1 + x, y1: box.y1 + y };
}

/** The box around everything selected, in canvas units. */
function selectionBox(): Box | null {
  let all: Box | null = null;
  for (const item of selectedItems()) {
    const box = canvasBounds(item);
    if (!all) all = { ...box };
    else {
      all.x0 = Math.min(all.x0, box.x0);
      all.y0 = Math.min(all.y0, box.y0);
      all.x1 = Math.max(all.x1, box.x1);
      all.y1 = Math.max(all.y1, box.y1);
    }
  }
  return all;
}

/** The frame around the selection, in screen pixels. */
function selectionFrame(): Box | null {
  const box = selectionBox();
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
    drawStroke(liveCtx, gesture.stroke, themeOf(board));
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
    liveCtx.strokeStyle = selectColor();
    liveCtx.stroke();
    liveCtx.setLineDash([]);
  }

  const frame = selectionFrame();
  if (frame) {
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    liveCtx.setLineDash([6, 4]);
    liveCtx.lineWidth = 1.5;
    liveCtx.strokeStyle = selectColor();
    liveCtx.strokeRect(frame.x0, frame.y0, frame.x1 - frame.x0, frame.y1 - frame.y0);
    liveCtx.setLineDash([]);
    liveCtx.fillStyle = "#ffffff";
    const handles = [...corners(frame), ...sideHandles(frame).map((handle) => handle.at)];
    for (const [x, y] of handles) {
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

/**
 * The handles on the left and right of a lone selected text box. They change
 * its wrap width; the corners scale it. Nothing else has them.
 */
function sideHandles(frame: Box): { side: WrapSide; at: [number, number] }[] {
  if (!selectedText()) {
    return [];
  }

  const middle = (frame.y0 + frame.y1) / 2;
  return [
    { side: "left", at: [frame.x0, middle] },
    { side: "right", at: [frame.x1, middle] },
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
  // The pens' colours appear when a text box is selected.
  const texts = selectedTexts();
  textColors.hidden = texts.length === 0;
  textColorButtons.forEach((button, index) => {
    const color = pens[index].color;
    button.style.background = color;
    button.classList.toggle("active", texts.length === 1 && texts[0].color === color);
  });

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
    // While a text box is open, a pen gives it its colour and the typing goes on.
    if (editing) {
      editing.draft = { ...editing.draft, color: pens[index].color };
      placeTextEditor();
      textEditor.focus();
      toolSettingsChanged();
      return;
    }
    setTool("pen");
  },
  changePen(index, pen) {
    pens = pens.map((old, i) => (i === index ? pen : old));
    toolSettingsChanged();
  },
  selectHighlighter() {
    setTool("highlighter");
  },
  changeHighlighter(pen) {
    highlighter = pen;
    toolSettingsChanged();
  },
  selectText() {
    setTool("text");
  },
  exportSvg() {
    void exportSvg();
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
  toggleInfoPanel() {
    const info = board.info ?? { ...newInfoPanel(today()), visible: false };
    changeInfo({ ...info, visible: !info.visible });
  },
  setInfoCorner(corner) {
    if (board.info) {
      changeInfo({ ...board.info, corner });
    }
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
    const empty = board.layers.length === 1 && board.layers[0].objects.length === 0 && !board.info;
    if (!empty) {
      const fresh = newLayer("Layer 1");
      activeIdAfterChange = fresh.id;
      changeLayers([fresh], undefined);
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

const infoPanel = new InfoPanelView(document.getElementById("info-panel") as HTMLElement, { change: changeInfo });

/** Today as 2026-12-17, in local time. */
function today(): string {
  const now = new Date();
  const two = (value: number): string => String(value).padStart(2, "0");

  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function refreshToolbar(): void {
  const theme = themeOf(board);
  // The title block belongs to the blueprint: off a blueprint it is kept but not shown.
  infoPanel.update(theme === "blueprint" && board.info?.visible ? board.info : null);

  toolbar.update({
    theme,
    infoVisible: board.info?.visible === true,
    infoCorner: board.info?.corner ?? null,
    pens,
    activePen,
    highlighter,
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
  liveCanvas.style.cursor = tool === "eraser" ? "none" : tool === "text" ? "text" : "crosshair";
  refreshMoveMenu();
}

/** The "Move to layer" menu lists every layer but the current one, front layer first. */
function refreshMoveMenu(): void {
  const current = activeLayer().id;
  moveMenu.replaceChildren(new Option("Move to layer…", ""));
  for (let i = board.layers.length - 1; i >= 0; i--) {
    const layer = board.layers[i];
    if (layer.id !== current) moveMenu.append(new Option(layer.name, layer.id));
  }
  moveMenu.hidden = board.layers.length < 2;
}

function setTool(next: Tool): void {
  commitText();
  tool = next;
  if (tool !== "lasso") selection = new Set();
  toolSettingsChanged();
}

function toolSettingsChanged(): void {
  savePenSettings({ pens, activePen, eraserMode, highlighter });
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
  placeTextEditor();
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

/** Replace the layer list as one undo step. A new board passes a new title block too. */
function changeLayers(layers: Layer[], info: InfoPanel | undefined = board.info): void {
  const before = snapshot();
  board.layers = layers;
  board.info = info;
  if (activeIdAfterChange) activeId = activeIdAfterChange;
  activeIdAfterChange = null;
  activeId = activeLayer().id;
  selection = new Set();
  record(before);
  redraw();
}

/** Replace the title block as one undo step. */
function changeInfo(info: InfoPanel): void {
  const before = snapshot();
  board.info = info;
  record(before);
}

function restore(state: Snapshot): void {
  cancelText();
  board.layers = state.layers;
  board.info = state.info;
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
  addPasted({
    type: "image",
    id,
    x: centreX - pictureWidth / 2,
    y: centreY - pictureHeight / 2,
    width: pictureWidth,
    height: pictureHeight,
    src,
  });
}

/**
 * The sticky note a paste should land on. A selected note takes it, and so
 * does the note that the selected thing is on. With nothing like that
 * selected, it is the note under the middle of the screen, if there is one.
 */
function pasteNote(): NoteObject | null {
  const items = selectedItems();
  if (items.length === 1) {
    if (items[0].note) return items[0].note;
    if (items[0].object.type === "note") return items[0].object;
  }
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  return noteAt(centreX, centreY);
}

/**
 * Fit something onto a sticky note. A note cuts off whatever hangs over its
 * edge, so text is wrapped to the note's width and a picture is shrunk to
 * fit, and both are centred on the note.
 */
function fitOntoNote<T extends TextObject | ImageObject>(object: T, note: NoteObject): T {
  const room = 0.88;
  if (object.type === "text") {
    const text = fitText({ ...object, width: Math.min(object.width, note.width * room) });
    const box = bounds(text);
    const textHeight = box.y1 - box.y0;
    return {
      ...text,
      x: note.x + (note.width - text.width) / 2,
      y: note.y + Math.max(note.height * 0.06, (note.height - textHeight) / 2),
    } as T;
  }
  const shrink = Math.min(1, (note.width * room) / object.width, (note.height * room) / object.height);
  const pictureWidth = object.width * shrink;
  const pictureHeight = object.height * shrink;
  return {
    ...object,
    x: note.x + (note.width - pictureWidth) / 2,
    y: note.y + (note.height - pictureHeight) / 2,
    width: pictureWidth,
    height: pictureHeight,
  };
}

/** Make something the one selected thing, with the lasso ready to move or resize it. */
function selectNew(id: string): void {
  tool = "lasso";
  selection = new Set([id]);
  eraserRing = null;
}

/**
 * Add pasted text or a pasted picture, selected. It goes on a sticky note
 * when one is selected or under the middle of the screen (see pasteNote), and
 * otherwise in the middle of the screen. `object` arrives centred on the screen.
 */
function addPasted(object: TextObject | ImageObject): void {
  commitText();
  const note = pasteNote();
  const before = snapshot();
  if (note) {
    const child = translateObject(fitOntoNote(object, note), -note.x, -note.y) as NoteChild;
    setActiveObjects(
      activeLayer().objects.map((other) => (other === note ? { ...note, objects: [...note.objects, child] } : other)),
    );
  } else {
    setActiveObjects([...activeLayer().objects, object]);
  }
  selectNew(object.id);
  record(before);
  redraw();
}

function addNote(): void {
  if (!canChangeLayer()) return;
  commitText();
  const size = NOTE_SIZE / view.zoom;
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  const note: NoteObject = {
    type: "note",
    id: newId(),
    x: centreX - size / 2,
    y: centreY - size / 2,
    width: size,
    height: size,
    color: noteColor,
    objects: [],
  };
  const before = snapshot();
  setActiveObjects([...activeLayer().objects, note]);
  selectNew(note.id);
  record(before);
  redraw();
}

function cleanText(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(/\t/g, INDENT).slice(0, TEXT_MAX_LENGTH);
}

/** Shrink a text box to its longest line, so its frame hugs the text. */
function fitText(text: TextObject): TextObject {
  const lines = layoutText(text).lines;
  const widest = Math.max(...lines.map((line) => measureLine(line, text.size)));
  return { ...text, width: Math.min(text.width, widest + text.size * 0.2) };
}

/** True for a box whose text fits its width without wrapping, so its frame hugs the text. */
function hugsText(text: TextObject): boolean {
  return layoutText(text).lines.length === text.text.split("\n").length;
}

/** How wide a text box on a sticky note may grow before it leaves the note. Off a note there is no limit. */
function roomFor(text: TextObject, note: NoteObject | null): number {
  return note ? Math.max(text.width, note.width - text.x - noteMargin(note)) : Infinity;
}

/** Change every selected text box, on the layer or on a sticky note, as one undo step. */
function changeSelectedText(change: (text: TextObject, note: NoteObject | null) => TextObject): void {
  if (selectedTexts().length === 0 || !canChangeLayer()) {
    return;
  }

  const apply = <T extends BoardObject>(object: T, note: NoteObject | null): T =>
    object.type === "text" && selection.has(object.id) ? (change(object, note) as T) : object;
  const before = snapshot();
  setActiveObjects(
    activeLayer().objects.map((object) =>
      object.type === "note"
        ? { ...object, objects: object.objects.map((child) => apply(child, object)) }
        : apply(object, null),
    ),
  );
  record(before);
  redraw();
}

/** Give the selected text boxes a colour. */
function setTextColor(color: string): void {
  if (selectedTexts().every((text) => text.color === color)) {
    return;
  }
  changeSelectedText((text) => ({ ...text, color }));
}

/** Step the font size of the selected text boxes. A box that hugged its text still does afterwards. */
function stepSelectedSize(factor: number): void {
  changeSelectedText((text, note) => {
    const next = resizeText(text, factor);
    return hugsText(text) ? fitText({ ...next, width: roomFor(text, note) }) : next;
  });
}

/** Step the font size of the box being typed in. */
function stepDraftSize(factor: number): void {
  if (!editing) {
    return;
  }

  const { draft, refit, original, into } = editing;
  const next = resizeText(draft, factor);
  // Off a sticky note, a box that has not wrapped widens with its font, so it still does not wrap.
  const onNote = original?.note != null || into !== undefined;
  const width = refit && !onNote ? draft.width * (next.size / draft.size) : draft.width;
  editing.draft = { ...next, width };
  placeTextEditor();
}

/** The font size step a key press asks for: Ctrl+Shift+> is bigger, Ctrl+Shift+< smaller. Null for any other key. */
function sizeStepOf(event: KeyboardEvent): number | null {
  if (!(event.ctrlKey || event.metaKey) || !event.shiftKey) {
    return null;
  }
  // The key's place on the keyboard, or failing that its character: layouts differ in which one they report.
  if (event.code === "Period" || BIGGER_KEYS.includes(event.key)) {
    return TEXT_SIZE_STEP;
  }
  if (event.code === "Comma" || SMALLER_KEYS.includes(event.key)) {
    return 1 / TEXT_SIZE_STEP;
  }
  return null;
}

/** Put pasted text on the board as a text box, in the current pen's colour. Long lines wrap. */
function addText(pasted: string): void {
  const value = cleanText(pasted).trim();
  if (value === "" || !canChangeLayer()) return;
  const fitted = fitText({
    type: "text",
    id: newId(),
    x: 0,
    y: 0,
    width: Math.min(TEXT_MAX_WIDTH, width - 48) / view.zoom,
    size: TEXT_SIZE / view.zoom,
    color: pens[activePen].color,
    text: value,
  });
  const box = bounds(fitted);
  const [centreX, centreY] = view.toCanvas(width / 2, height / 2);
  addPasted({ ...fitted, x: centreX - (box.x1 - box.x0) / 2, y: centreY - (box.y1 - box.y0) / 2 });
}

// ---- Typing text -----------------------------------------------------------
// A text box is typed in an ordinary text field laid exactly over its place
// on the board. When the field is left, the text goes onto the board.

interface Editing {
  /** The text box being changed, or null for a new one. */
  original: Located | null;
  /** Where the box is and how it looks, in canvas units. */
  draft: TextObject;
  /**
   * True for a box whose text did not wrap. It gets room to grow while it is
   * typed in, and hugs its text again afterwards. A box that wraps keeps the
   * width it was given.
   */
  refit: boolean;
  /** For a new box typed onto a sticky note: that note's id. The text goes on that note. */
  into?: string;
}
let editing: Editing | null = null;

/** The gap between a sticky note's edge and text typed onto it, for a note of this width. */
function noteMargin(note: NoteObject): number {
  return note.width * 0.06;
}

/** A text box on a sticky note is on the note's paper, not the blueprint's. */
let editorTheme: Theme = "paper";

function placeTextEditor(): void {
  if (!editing) return;
  const draft = editing.draft;
  textEditor.style.left = (draft.x - view.x) * view.zoom + "px";
  textEditor.style.top = (draft.y - view.y) * view.zoom + "px";
  textEditor.style.width = draft.width * view.zoom + "px";
  textEditor.style.fontSize = draft.size * view.zoom + "px";
  textEditor.style.color = inkFor(draft.color, editorTheme);
  textEditor.style.height = "auto";
  textEditor.style.height = textEditor.scrollHeight + "px";
}

/** A place on the screen, in pixels. */
interface ScreenPoint {
  x: number;
  y: number;
}

/** Which character of the open field is under a point. The end of the text when none is. */
function caretAt(point: ScreenPoint): number {
  const position = document.caretPositionFromPoint?.(point.x, point.y);
  return position?.offsetNode === textEditor ? position.offset : textEditor.value.length;
}

/**
 * `fromKeyboard` is true when a key press opened the field, so there is no click to wait for.
 * `clicked` is where a click opened it: the caret goes there, or to the end of the text without one.
 */
function openTextEditor(next: Editing, fromKeyboard = false, clicked?: ScreenPoint): void {
  commitText();
  // The field covers the text it replaces, in the colour of what is behind it.
  const behind = next.original?.note ?? activeLayer().objects.find((object) => object.id === next.into);
  editing = next;
  selection = new Set();
  textEditor.value = next.draft.text;
  editorTheme = behind?.type === "note" ? "paper" : themeOf(board);
  textEditor.style.background = behind?.type === "note" ? behind.color : paperFor(editorTheme, PAPER);
  textEditor.hidden = false;
  placeTextEditor();
  redrawLive();
  const focus = (): void => {
    textEditor.focus();
    const caret = clicked ? caretAt(clicked) : textEditor.value.length;
    textEditor.setSelectionRange(caret, caret);
  };
  // After a click, wait for it to finish, or it takes the focus straight back.
  if (fromKeyboard) focus();
  else window.setTimeout(focus, 0);
}

/** Start a new text box at a canvas point, in the current pen's colour. */
function typeAt(cx: number, cy: number): void {
  const size = TEXT_SIZE / view.zoom;
  // On a sticky note the box stops short of the note's edge, so the text wraps on the note.
  const note = noteAt(cx, cy);
  const room = note ? Math.max(size * 3, note.x + note.width - cx - size * 0.5) : Infinity;
  openTextEditor({
    original: null,
    refit: true,
    draft: {
      type: "text",
      id: newId(),
      x: cx,
      y: cy - (size * 1.35) / 2,
      width: Math.min(TEXT_TYPING_WIDTH / view.zoom, room),
      size,
      color: pens[activePen].color,
      text: "",
    },
  });
}

/**
 * Open a text box for typing. `append` is added to the end of its text, for a key that was just pressed.
 * `clicked` is where it was clicked, for the caret.
 */
function editText(item: Located, append = "", clicked?: ScreenPoint): void {
  if (item.object.type !== "text") return;
  const text = item.object;
  const note = item.note;
  const refit = hugsText(text);
  const placed = note ? (translateObject(text, note.x, note.y) as TextObject) : text;
  // A box that has not wrapped gets room to grow, but on a sticky note only as far as the note's edge.
  const room = roomFor(text, note);
  const width = refit ? Math.min(Math.max(placed.width, TEXT_TYPING_WIDTH / view.zoom), room) : placed.width;
  openTextEditor({ original: item, draft: { ...placed, width, text: text.text + append }, refit }, append !== "", clicked);
}

/**
 * Type onto a sticky note from the keyboard. The text starts at the note's
 * top-left corner and wraps at its right edge. If the note already has text
 * there, typing carries on at the end of it.
 */
function typeOnNote(note: NoteObject, first: string): void {
  const margin = noteMargin(note);
  const existing = note.objects.find(
    (child) => child.type === "text" && Math.abs(child.x - margin) < 0.5 && Math.abs(child.y - margin) < 0.5,
  );
  if (existing) {
    editText({ object: existing, note }, first);
    return;
  }
  openTextEditor(
    {
      original: null,
      refit: true,
      into: note.id,
      draft: {
        type: "text",
        id: newId(),
        x: note.x + margin,
        y: note.y + margin,
        width: note.width - 2 * margin,
        size: TEXT_SIZE / view.zoom,
        color: pens[activePen].color,
        text: first,
      },
    },
    true,
  );
}

/** Drop what is being typed without changing the board. */
function cancelText(): void {
  editing = null;
  textEditor.hidden = true;
}

/** Put what was typed onto the board. An emptied text box is removed. */
function commitText(): void {
  if (!editing) return;
  const { original, draft, refit, into } = editing;
  cancelText();
  const value = cleanText(textEditor.value).trimEnd();

  if (!original) {
    if (value.trim() === "") return;
    const text = fitText({ ...draft, text: value });
    const note = activeLayer().objects.find((object) => object.id === into);
    const before = snapshot();
    if (note?.type === "note") {
      // Typed onto a chosen note: it goes on that note, at the place it was typed.
      const child = translateObject(text, -note.x, -note.y) as NoteChild;
      setActiveObjects(
        activeLayer().objects.map((object) => (object === note ? { ...note, objects: [...note.objects, child] } : object)),
      );
    } else {
      setActiveObjects([...activeLayer().objects, text]);
      rehome(new Set([text.id]));
    }
    record(before);
    redraw();
    return;
  }

  const old = original.object as TextObject;
  const { size, color } = draft;
  const same = value === old.text && size === old.size && color === old.color;
  if (same || !locate(old.id)) return;
  const before = snapshot();
  const next = refit ? fitText({ ...old, size, color, width: draft.width, text: value }) : { ...old, size, color, text: value };
  const change = <T extends BoardObject>(object: T): T[] =>
    object.id !== old.id ? [object] : value.trim() === "" ? [] : [next as T];
  setActiveObjects(
    activeLayer().objects.flatMap((object): BoardObject[] =>
      object.type === "note" ? [{ ...object, objects: object.objects.flatMap(change) }] : change(object),
    ),
  );
  record(before);
  redraw();
}

textEditor.addEventListener("input", placeTextEditor);
textEditor.addEventListener("blur", (event) => {
  // A pen button recolours the open box, so going to one does not close it.
  const next = event.relatedTarget;
  if (next instanceof HTMLElement && next.closest(PEN_BUTTON) && !next.querySelector(".highlighter-bar")) {
    return;
  }
  commitText();
});
/** Make an edit as if it were typed, so the field's own undo takes it back. */
function typeEdit(edit: TextEdit): void {
  textEditor.setSelectionRange(edit.from, edit.to);
  if (edit.insert === "") {
    document.execCommand("delete");
  } else {
    document.execCommand("insertText", false, edit.insert);
  }
  textEditor.setSelectionRange(edit.selectStart, edit.selectEnd);
}

/** What Tab or Enter does in the field, or null when the key is left to the browser. */
function keyEdit(event: KeyboardEvent): TextEdit | null {
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
    return null;
  }

  const { value, selectionStart: start, selectionEnd: end } = textEditor;
  if (event.key === "Tab") {
    return event.shiftKey ? outdentLines(value, start, end) : indentLines(value, start, end);
  }
  if (event.key === "Enter" && !event.shiftKey && start === end) {
    return continueList(value, start);
  }
  return null;
}

textEditor.addEventListener("keydown", (event) => {
  // Tab would move on to the toolbar, which closes the box. It indents instead.
  if (event.key === "Tab") {
    event.preventDefault();
  }

  const step = sizeStepOf(event);
  if (step !== null) {
    event.preventDefault();
    stepDraftSize(step);
    return;
  }

  const edit = keyEdit(event);
  if (edit) {
    event.preventDefault();
    typeEdit(edit);
    return;
  }

  // Esc drops what was typed. Ctrl+Enter keeps it, as leaving the field does.
  if (event.key === "Escape") {
    cancelText();
    return;
  }

  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    commitText();
  }
});

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Save the visible layers as one SVG drawing, with the pictures inside it. */
async function exportSvg(): Promise<void> {
  commitText();
  try {
    const urls = new Map<string, string>();
    for (const [path, blob] of pictureBlobs()) urls.set(path, await blobToDataUrl(blob));
    const svg = boardToSvg(board, urls);
    if (!svg) {
      showToast("There is nothing on the board to export.");
      return;
    }
    const name = await saveFile(new Blob([svg], { type: "image/svg+xml" }), "board.svg", "SVG drawing", ".svg");
    if (name) showToast("Exported " + name);
  } catch (error) {
    showToast("Could not export: " + (error instanceof Error ? error.message : "unknown error"));
  }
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

/**
 * The front-most thing on the active layer under a canvas point. On a sticky
 * note, what is on the note comes before the note itself.
 */
function pick(cx: number, cy: number): Located | null {
  const slack = 6 / view.zoom;
  const hit = (object: BoardObject, x: number, y: number): boolean => {
    const box = bounds(object);
    if (x < box.x0 - slack || x > box.x1 + slack || y < box.y0 - slack || y > box.y1 + slack) return false;
    return object.type !== "stroke" || hitsStroke(object.points, x, y, slack + maxWidth(object.width) / 2);
  };
  // Highlighter is wide and sits over what it marks, so it is only picked when nothing else is there.
  const isHighlight = (object: BoardObject): boolean => object.type === "stroke" && object.highlight === true;
  const frontMost = <T extends BoardObject>(list: T[], x: number, y: number): T | null => {
    for (const wantHighlight of [false, true]) {
      for (let i = list.length - 1; i >= 0; i--) {
        if (isHighlight(list[i]) === wantHighlight && hit(list[i], x, y)) return list[i];
      }
    }
    return null;
  };

  // A sticky note covers the rest of its layer, so notes are tried first.
  const objects = drawOrder(activeLayer().objects);
  const notes = objects.filter((object): object is NoteObject => object.type === "note");
  const note = frontMost(notes, cx, cy);
  if (note) {
    const child = frontMost(note.objects, cx - note.x, cy - note.y);
    return child ? { object: child, note } : { object: note, note: null };
  }
  const object = frontMost(objects, cx, cy);
  return object ? { object, note: null } : null;
}

/**
 * Put things where they now belong. Something whose middle is over a sticky
 * note goes onto that note, and something dragged off its note goes back to
 * the layer. Notes themselves always stay on the layer.
 */
function rehome(ids: Iterable<string>): void {
  for (const id of ids) {
    const item = locate(id);
    if (!item || item.object.type === "note") continue;
    const child = item.object;
    const from = item.note;
    const onCanvas = from ? (translateObject(child, from.x, from.y) as NoteChild) : child;
    const box = bounds(onCanvas);
    const to = noteAt((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
    if (to === from) continue;

    const lifted = from
      ? activeLayer().objects.map((object) =>
          object === from ? { ...from, objects: from.objects.filter((other) => other !== child) } : object,
        )
      : activeLayer().objects.filter((object) => object !== child);
    setActiveObjects(
      to
        ? lifted.map((object) =>
            object === to
              ? { ...to, objects: [...to.objects, translateObject(onCanvas, -to.x, -to.y) as NoteChild] }
              : object,
          )
        : [...lifted, onCanvas],
    );
  }
}

/** The layer's objects with the selected ones taken out, from the layer and from its notes. */
function withoutSelection(): BoardObject[] {
  return activeLayer()
    .objects.filter((object) => !selection.has(object.id))
    .map((object) =>
      object.type === "note" && object.objects.some((child) => selection.has(child.id))
        ? { ...object, objects: object.objects.filter((child) => !selection.has(child.id)) }
        : object,
    );
}

/** Send what is selected to another layer. Things on a note come off it. */
function moveSelectionToLayer(targetId: string): void {
  const target = board.layers.find((layer) => layer.id === targetId);
  const items = selectedItems();
  if (!target || items.length === 0 || !canChangeLayer()) return;
  if (target.locked) {
    showToast(`${target.name} is locked. Unlock it to move things there.`);
    return;
  }
  const moved = items.map((item) => (item.note ? translateObject(item.object, item.note.x, item.note.y) : item.object));
  const before = snapshot();
  setActiveObjects(withoutSelection());
  board.layers = board.layers.map((layer) =>
    layer.id === targetId ? { ...layer, objects: [...layer.objects, ...moved] } : layer,
  );
  selection = new Set();
  record(before);
  redraw();
  showToast(`Moved to ${target.name}`);
}

moveMenu.addEventListener("change", () => {
  const targetId = moveMenu.value;
  moveMenu.value = "";
  if (targetId) moveSelectionToLayer(targetId);
});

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
  setActiveObjects(withoutSelection());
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
  | { kind: "text"; pointerId: number }
  /** `path` is the loop so far, flat x, y in canvas units. */
  | { kind: "lasso"; pointerId: number; path: number[]; startX: number; startY: number; far: boolean }
  | { kind: "move"; pointerId: number; before: Snapshot; base: BoardObject[]; startX: number; startY: number; moved: boolean }
  /** Dragging one side of a text box. `startX` is where the drag began, in canvas units. */
  | { kind: "wrap"; pointerId: number; before: Snapshot; base: BoardObject[]; side: WrapSide; startX: number; moved: boolean }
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
    // On a short box the side handles are close to the corners, so they reach less far.
    const sideReach = Math.min(HANDLE_REACH, (frame.y1 - frame.y0) / 4);
    for (const { side, at } of sideHandles(frame)) {
      if (Math.hypot(event.clientX - at[0], event.clientY - at[1]) > sideReach) {
        continue;
      }
      gesture = { kind: "wrap", pointerId: event.pointerId, before: snapshot(), base, side, startX: cx, moved: false };
      redrawLive();
      return;
    }

    const frameCorners = corners(frame);
    for (let i = 0; i < 4; i++) {
      const [hx, hy] = frameCorners[i];
      if (Math.hypot(event.clientX - hx, event.clientY - hy) > HANDLE_REACH) continue;
      // Resize about the opposite corner of the objects themselves.
      const box = selectionBox() as Box;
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
  commitText();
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

  if (tool === "text") {
    // The text field opens when the pen lifts, so the press does not take its focus away.
    gesture = { kind: "text", pointerId: event.pointerId };
    return;
  }

  const highlighting = tool === "highlighter";
  const pen = highlighting ? highlighter : pens[activePen];
  let [x, y] = view.toCanvas(event.clientX, event.clientY);
  // Starting on or beside a ruler makes the whole stroke follow that edge.
  const snap = findSnap(rulers, x, y, view.zoom, SNAP_REACH / view.zoom);
  if (snap) [x, y] = snapToEdge(snap, x, y);
  const stroke: Stroke = {
    type: "stroke",
    id: newId(),
    color: pen.color,
    width: pen.width,
    points: [round(x), round(y), highlighting ? 0.5 : round(pressureOf(event))],
    ...(highlighting ? { highlight: true } : {}),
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

/**
 * Show the selected objects moved or resized from where they were when the
 * drag began. `change` is given the corner of the note the object is on (or
 * 0, 0 on the layer), because things on a note are measured from that corner.
 */
function transformSelection(
  base: BoardObject[],
  change: (object: BoardObject, originX: number, originY: number) => BoardObject,
): void {
  setActiveObjects(
    base.map((object) => {
      if (selection.has(object.id)) return change(object, 0, 0);
      if (object.type !== "note" || !object.objects.some((child) => selection.has(child.id))) return object;
      return {
        ...object,
        objects: object.objects.map((child) =>
          selection.has(child.id) ? (change(child, object.x, object.y) as NoteChild) : child,
        ),
      };
    }),
  );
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
    case "wrap": {
      const { side, startX } = gesture;
      const dx = cx - startX;
      gesture.moved = true;
      transformSelection(gesture.base, (object) => {
        if (object.type !== "text") {
          return object;
        }
        const edge = side === "left" ? object.x : object.x + object.width;
        return setWrapWidth(object, side, edge + dx);
      });
      break;
    }
    case "scale": {
      const { anchorX, anchorY } = gesture;
      const factor = Math.max(0.05, Math.hypot(cx - anchorX, cy - anchorY) / gesture.startDistance);
      gesture.moved = true;
      transformSelection(gesture.base, (object, originX, originY) =>
        scaleObject(object, anchorX - originX, anchorY - originY, factor),
      );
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
        drawStroke(boardCtx, finished.stroke, themeOf(board));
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
        const caught: string[] = [];
        for (const object of objects) {
          if (lassoCatches(object, finished.path, bounds(object))) {
            caught.push(object.id);
          } else if (object.type === "note") {
            // A loop that does not take the note can still pick up things on it.
            const loop = finished.path.map((value, i) => value - (i % 2 === 0 ? object.x : object.y));
            for (const child of object.objects) {
              if (lassoCatches(child, loop, bounds(child))) caught.push(child.id);
            }
          }
        }
        selection = new Set(caught);
      } else {
        // A tap picks up the one thing under it.
        const hit = pick(finished.path[0], finished.path[1]);
        selection = new Set(hit ? [hit.object.id] : []);
      }
      redrawLive();
      break;
    }
    case "move":
    case "wrap":
    case "scale":
      if (finished.moved) {
        rehome(selection);
        record(finished.before);
      }
      redraw();
      break;
    case "text": {
      const [x, y] = view.toCanvas(event.clientX, event.clientY);
      const hit = pick(x, y);
      if (hit?.object.type === "text") editText(hit, "", { x: event.clientX, y: event.clientY });
      else typeAt(x, y);
      break;
    }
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
// With the lasso, a double tap on a text box opens it for typing.
liveCanvas.addEventListener("dblclick", (event) => {
  if (tool !== "lasso" || !canChangeLayer()) return;
  const [x, y] = view.toCanvas(event.clientX, event.clientY);
  const hit = pick(x, y);
  if (hit?.object.type === "text") editText(hit, "", { x: event.clientX, y: event.clientY });
});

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

  const step = sizeStepOf(event);
  if (step !== null && tool === "lasso") {
    stepSelectedSize(step);
    event.preventDefault();
    return;
  }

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

  // With one text box selected, Enter or F2 opens it for typing.
  if (tool === "lasso" && (event.key === "Enter" || event.key === "F2") && canChangeLayer()) {
    const text = selectedText();
    if (text) {
      editText(text);
      event.preventDefault();
      return;
    }
  }

  // With a sticky note selected, typing writes on the note. Shortcut keys are letters too,
  // so they wait until the note is let go of (Esc).
  if (tool === "lasso" && event.key.length === 1 && !event.altKey && !event.isComposing) {
    const note = selectedNote();
    if (note && canChangeLayer()) {
      typeOnNote(note, event.key);
      event.preventDefault();
      return;
    }
  }

  if (key === " ") {
    spaceDown = true;
    event.preventDefault();
  } else if (key >= "1" && key <= "4") {
    activePen = Number(key) - 1;
    toolbar.closePopovers();
    setTool("pen");
  } else if (key === "h") {
    toolbar.closePopovers();
    setTool("highlighter");
  } else if (key === "t") {
    toolbar.closePopovers();
    setTool("text");
    event.preventDefault();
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
