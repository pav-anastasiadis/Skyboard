// The bottom menu: four pens, the eraser, the lasso, layers, undo and redo,
// zoom, and board files.

import { CORNERS, inkFor } from "./blueprint.js";
import type { Theme } from "./blueprint.js";
import type { RulerKind } from "./ruler-geometry.js";
import type { Corner, EraserMode, PenSlot, Tool } from "./types.js";

export interface LayerInfo {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
}

export interface ToolbarState {
  pens: PenSlot[];
  activePen: number;
  highlighter: PenSlot;
  tool: Tool;
  eraserMode: EraserMode;
  /** Bottom layer first, as in the board file. */
  layers: LayerInfo[];
  activeLayerId: string;
  /** Which drawing aids are out on the board. */
  rulers: Record<RulerKind, boolean>;
  zoom: number;
  /** On a blueprint the layers pop-up also holds the title block's controls. */
  theme: Theme;
  infoVisible: boolean;
  /** Null until the title block has been switched on once. */
  infoCorner: Corner | null;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolbarActions {
  selectPen(index: number): void;
  changePen(index: number, pen: PenSlot): void;
  selectHighlighter(): void;
  changeHighlighter(pen: PenSlot): void;
  selectEraser(): void;
  setEraserMode(mode: EraserMode): void;
  selectLasso(): void;
  selectText(): void;
  addNote(): void;
  toggleRuler(kind: RulerKind): void;
  selectLayer(id: string): void;
  addLayer(): void;
  renameLayer(id: string, name: string): void;
  deleteLayer(id: string): void;
  /** Move a layer one step towards the front (+1) or the back (-1). */
  moveLayer(id: string, direction: 1 | -1): void;
  toggleLayerVisible(id: string): void;
  toggleLayerLocked(id: string): void;
  toggleInfoPanel(): void;
  setInfoCorner(corner: Corner): void;
  undo(): void;
  redo(): void;
  resetZoom(): void;
  newBoard(): void;
  openBoard(): void;
  saveBoard(): void;
  exportSvg(): void;
}

export const SWATCHES = [
  "#1b1f23", "#5f6b7a", "#1f5fd6", "#0d8fb8", "#1a8f4c", "#7a9a12",
  "#e0a100", "#e8590c", "#d62839", "#c2255c", "#7b3fc4", "#8a5a2b",
];
export const HIGHLIGHT_SWATCHES = ["#ffe14d", "#a6e86f", "#ff9ecb", "#7fd4ff", "#ffb347"];
export const MIN_HIGHLIGHT_WIDTH = 8;
export const MAX_HIGHLIGHT_WIDTH = 40;
export const MIN_PEN_WIDTH = 1;
export const MAX_PEN_WIDTH = 16;

const icon = (paths: string, size = 22): string =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const PATHS = {
  eraser: '<path d="M8.5 19.5 3.8 14.8a1.6 1.6 0 0 1 0-2.3l8.7-8.7a1.6 1.6 0 0 1 2.3 0l5.4 5.4a1.6 1.6 0 0 1 0 2.3l-8 8z"/><path d="m8.6 8.9 6.5 6.5"/><path d="M8.5 19.5H20"/>',
  lasso: '<ellipse cx="12" cy="9.5" rx="8.5" ry="5.5" stroke-dasharray="2.6 2.6"/><path d="M6.5 14c-1.6 0-2.5.9-2.5 2s.9 2 2 2 2-.9 2-2c0 2.2-1 3.6-3 4.5"/>',
  note: '<path d="M5 4h14a1 1 0 0 1 1 1v9l-6 6H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z"/><path d="M20 14h-5a1 1 0 0 0-1 1v5"/>',
  text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  export: '<path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
  ruler: '<path d="m3.5 15.5 12-12 5 5-12 12z"/><path d="m7 12 1.8 1.8M10 9l1.8 1.8M13 6l1.8 1.8"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/><path d="m3 17 9 5 9-5"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
  newBoard: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 12v6M9 15h6"/>',
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  save: '<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v6h8V3"/><path d="M7 21v-7h10v7"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M10.6 5.1A10.6 10.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.5 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.4-1.6"/><path d="m3 3 18 18"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.5-2"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

/** A square with one corner filled in, for picking the title block's corner. */
function cornerIcon(corner: Corner): string {
  const x = corner.endsWith("left") ? 4 : 12;
  const y = corner.startsWith("top") ? 4 : 12;

  return icon(
    `<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="${x}" y="${y}" width="8" height="8" fill="currentColor" stroke="none"/>`,
    18,
  );
}

const CORNER_NAMES: Record<Corner, string> = {
  "top-left": "top left",
  "top-right": "top right",
  "bottom-left": "bottom left",
  "bottom-right": "bottom right",
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function iconButton(className: string, html: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = make("button", className);
  button.type = "button";
  button.innerHTML = html;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

type OpenPopover = number | "highlighter" | "eraser" | "layers" | "rulers" | null;

export class Toolbar {
  private state: ToolbarState | null = null;
  private readonly bar: HTMLElement;
  private readonly popover: HTMLElement;
  private readonly penButtons: HTMLButtonElement[] = [];
  private readonly penDots: HTMLElement[] = [];
  private readonly highlighterButton: HTMLButtonElement;
  private readonly highlighterBar: HTMLElement;
  private readonly textButton: HTMLButtonElement;
  private readonly eraserButton: HTMLButtonElement;
  private readonly lassoButton: HTMLButtonElement;
  private readonly rulerButton: HTMLButtonElement;
  private readonly layerButton: HTMLButtonElement;
  private readonly layerName: HTMLElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly zoomButton: HTMLButtonElement;
  /** Which pop-up is open: a pen index, "eraser", "layers", or nothing. */
  private open: OpenPopover = null;
  /** The layer whose name is being typed, so the list is not rebuilt under the text box. */
  private renaming: string | null = null;

  constructor(root: HTMLElement, private readonly actions: ToolbarActions) {
    this.bar = make("div", "toolbar");
    this.bar.setAttribute("role", "toolbar");
    this.bar.setAttribute("aria-label", "Drawing tools");
    this.popover = make("div", "popover");
    this.popover.hidden = true;

    for (let i = 0; i < 4; i++) {
      const button = make("button", "tool pen");
      button.type = "button";
      const dot = make("span", "pen-dot");
      button.append(dot);
      button.addEventListener("click", () => this.onPenClick(i));
      this.penButtons.push(button);
      this.penDots.push(dot);
      this.bar.append(button);
    }

    this.highlighterButton = make("button", "tool pen");
    this.highlighterButton.type = "button";
    this.highlighterBar = make("span", "highlighter-bar");
    this.highlighterButton.append(this.highlighterBar);
    this.highlighterButton.addEventListener("click", () => this.onHighlighterClick());
    this.bar.append(this.highlighterButton);

    this.bar.append(make("span", "divider"));
    this.eraserButton = iconButton("tool", icon(PATHS.eraser), "Eraser (E). Click again for its modes.", () =>
      this.onEraserClick(),
    );
    this.lassoButton = iconButton("tool", icon(PATHS.lasso), "Lasso (L). Circle things to move or resize them.", () => {
      this.closePopovers();
      actions.selectLasso();
    });
    const noteButton = iconButton("tool", icon(PATHS.note), "Add a sticky note", () => {
      this.closePopovers();
      actions.addNote();
    });
    this.rulerButton = iconButton("tool", icon(PATHS.ruler), "Rulers and protractor", () => {
      const wasOpen = this.open === "rulers";
      this.closePopovers();
      if (!wasOpen) this.showRulerPopover();
    });
    this.textButton = iconButton("tool", icon(PATHS.text), "Text (T). Click the board to type, or a text box to change it.", () => {
      this.closePopovers();
      actions.selectText();
    });
    this.bar.append(this.eraserButton, this.lassoButton, this.textButton, noteButton, this.rulerButton);

    this.bar.append(make("span", "divider"));
    this.layerButton = make("button", "tool layer-button");
    this.layerButton.type = "button";
    this.layerButton.innerHTML = icon(PATHS.layers);
    this.layerName = make("span", "layer-button-name");
    this.layerButton.append(this.layerName);
    this.layerButton.addEventListener("click", () => {
      const wasOpen = this.open === "layers";
      this.closePopovers();
      if (!wasOpen) this.showLayerPopover();
    });
    this.bar.append(this.layerButton);

    this.bar.append(make("span", "divider"));
    this.undoButton = iconButton("tool", icon(PATHS.undo), "Undo (Ctrl+Z)", () => actions.undo());
    this.redoButton = iconButton("tool", icon(PATHS.redo), "Redo (Ctrl+Y)", () => actions.redo());
    this.bar.append(this.undoButton, this.redoButton);

    this.bar.append(make("span", "divider"));
    this.zoomButton = make("button", "tool zoom");
    this.zoomButton.type = "button";
    this.zoomButton.title = "Zoom. Click to go back to 100%.";
    this.zoomButton.addEventListener("click", () => actions.resetZoom());
    this.bar.append(this.zoomButton);

    this.bar.append(make("span", "divider"));
    this.bar.append(
      iconButton("tool", icon(PATHS.newBoard), "New board", () => actions.newBoard()),
      iconButton("tool", icon(PATHS.open), "Open a board file (Ctrl+O)", () => actions.openBoard()),
      iconButton("tool", icon(PATHS.save), "Save the board to a file (Ctrl+S)", () => actions.saveBoard()),
      iconButton("tool", icon(PATHS.export), "Export the board as an SVG drawing", () => actions.exportSvg()),
    );

    root.append(this.popover, this.bar);
    window.addEventListener("resize", () => this.closePopovers());
  }

  update(state: ToolbarState): void {
    this.state = state;
    state.pens.forEach((pen, i) => {
      const active = state.tool === "pen" && state.activePen === i;
      const button = this.penButtons[i];
      const size = Math.round(8 + ((pen.width - MIN_PEN_WIDTH) / (MAX_PEN_WIDTH - MIN_PEN_WIDTH)) * 20);
      this.penDots[i].style.width = size + "px";
      this.penDots[i].style.height = size + "px";
      this.penDots[i].style.background = inkFor(pen.color, state.theme);
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      const label = `Pen ${i + 1} (${i + 1})` + (active ? ". Click again to change it." : "");
      button.title = label;
      button.setAttribute("aria-label", label);
    });

    const highlighting = state.tool === "highlighter";
    const barHeight = Math.round(
      6 + ((state.highlighter.width - MIN_HIGHLIGHT_WIDTH) / (MAX_HIGHLIGHT_WIDTH - MIN_HIGHLIGHT_WIDTH)) * 16,
    );
    this.highlighterBar.style.height = barHeight + "px";
    this.highlighterBar.style.background = state.highlighter.color;
    this.highlighterButton.classList.toggle("active", highlighting);
    this.highlighterButton.setAttribute("aria-pressed", String(highlighting));
    const highlighterLabel = "Highlighter (H)" + (highlighting ? ". Click again to change it." : "");
    this.highlighterButton.title = highlighterLabel;
    this.highlighterButton.setAttribute("aria-label", highlighterLabel);

    const typing = state.tool === "text";
    this.textButton.classList.toggle("active", typing);
    this.textButton.setAttribute("aria-pressed", String(typing));

    const erasing = state.tool === "eraser";
    this.eraserButton.classList.toggle("active", erasing);
    this.eraserButton.setAttribute("aria-pressed", String(erasing));
    const lassoing = state.tool === "lasso";
    this.lassoButton.classList.toggle("active", lassoing);
    this.lassoButton.setAttribute("aria-pressed", String(lassoing));

    const layer = state.layers.find((item) => item.id === state.activeLayerId);
    this.layerName.textContent = layer?.name ?? "";
    const layerNote = layer?.locked ? " (locked)" : layer && !layer.visible ? " (hidden)" : "";
    this.layerButton.classList.toggle("blocked", layerNote !== "");
    const layerLabel = `Layer: ${layer?.name ?? ""}${layerNote}. Click to see all ${state.layers.length}.`;
    this.layerButton.title = layerLabel;
    this.layerButton.setAttribute("aria-label", layerLabel);

    this.undoButton.disabled = !state.canUndo;
    this.redoButton.disabled = !state.canRedo;
    this.zoomButton.textContent = Math.round(state.zoom * 100) + "%";

    const anyRuler = state.rulers.long || state.rulers.short || state.rulers.protractor;
    this.rulerButton.classList.toggle("active", anyRuler);
    this.rulerButton.setAttribute("aria-pressed", String(anyRuler));

    if (this.open === "layers" && !this.renaming) this.showLayerPopover();
    if (this.open === "rulers") this.showRulerPopover();
  }

  closePopovers(): void {
    if (this.open === null) return;
    this.open = null;
    this.renaming = null;
    this.popover.hidden = true;
    this.popover.classList.remove("wide");
    this.popover.replaceChildren();
  }

  private onPenClick(index: number): void {
    const state = this.state;
    if (!state) return;
    const wasActive = state.tool === "pen" && state.activePen === index;
    const wasOpen = this.open === index;
    this.closePopovers();
    if (!wasActive) this.actions.selectPen(index);
    else if (!wasOpen) this.showPenPopover(index);
  }

  private onHighlighterClick(): void {
    const state = this.state;
    if (!state) return;
    const wasActive = state.tool === "highlighter";
    const wasOpen = this.open === "highlighter";
    this.closePopovers();
    if (!wasActive) this.actions.selectHighlighter();
    else if (!wasOpen) this.showHighlighterPopover();
  }

  private showHighlighterPopover(): void {
    const state = this.state;
    if (!state) return;
    const pen = { ...state.highlighter };
    const apply = (): void => this.actions.changeHighlighter({ ...pen });

    const swatches = make("div", "swatches five");
    const buttons: HTMLButtonElement[] = [];
    const mark = (): void => {
      for (const button of buttons) button.classList.toggle("active", button.dataset.color === pen.color);
    };
    for (const color of HIGHLIGHT_SWATCHES) {
      const swatch = make("button", "swatch");
      swatch.type = "button";
      swatch.dataset.color = color;
      swatch.style.background = color;
      swatch.setAttribute("aria-label", "Colour " + color);
      swatch.addEventListener("click", () => {
        pen.color = color;
        mark();
        preview();
        apply();
      });
      buttons.push(swatch);
      swatches.append(swatch);
    }

    const widthRow = make("label", "row");
    const widthLabel = make("span", "");
    const slider = make("input");
    slider.type = "range";
    slider.id = "highlighter-width";
    slider.min = String(MIN_HIGHLIGHT_WIDTH);
    slider.max = String(MAX_HIGHLIGHT_WIDTH);
    slider.step = "1";
    slider.value = String(pen.width);
    slider.addEventListener("input", () => {
      pen.width = Number(slider.value);
      preview();
      apply();
    });
    widthRow.append(widthLabel, slider);

    const box = make("div", "pen-preview tall");
    const line = make("span", "pen-preview-line");
    box.append(line);
    const preview = (): void => {
      widthLabel.textContent = "Thickness " + pen.width;
      line.style.height = pen.width + "px";
      line.style.background = pen.color;
    };

    const note = make("p", "popover-note", "Tints what is under it and leaves the writing dark.");
    this.popover.replaceChildren(make("div", "popover-title", "Highlighter"), swatches, widthRow, box, note);
    mark();
    preview();
    this.open = "highlighter";
    this.place(this.highlighterButton);
  }

  private onEraserClick(): void {
    const state = this.state;
    if (!state) return;
    const wasActive = state.tool === "eraser";
    const wasOpen = this.open === "eraser";
    this.closePopovers();
    if (!wasActive) this.actions.selectEraser();
    else if (!wasOpen) this.showEraserPopover();
  }

  private showPenPopover(index: number): void {
    const state = this.state;
    if (!state) return;
    const pen = { ...state.pens[index] };
    const apply = (): void => this.actions.changePen(index, { ...pen });

    const swatches = make("div", "swatches");
    const swatchButtons: HTMLButtonElement[] = [];
    const markSwatch = (): void => {
      for (const button of swatchButtons) button.classList.toggle("active", button.dataset.color === pen.color);
    };
    for (const color of SWATCHES) {
      const swatch = make("button", "swatch");
      swatch.type = "button";
      swatch.dataset.color = color;
      swatch.style.background = color;
      swatch.setAttribute("aria-label", "Colour " + color);
      swatch.addEventListener("click", () => {
        pen.color = color;
        custom.value = color;
        markSwatch();
        drawPreview();
        apply();
      });
      swatchButtons.push(swatch);
      swatches.append(swatch);
    }

    const customRow = make("label", "row");
    customRow.append(make("span", "", "Any colour"));
    const custom = make("input");
    custom.type = "color";
    custom.id = "pen-custom-color";
    custom.value = pen.color;
    custom.addEventListener("input", () => {
      pen.color = custom.value;
      markSwatch();
      drawPreview();
      apply();
    });
    customRow.append(custom);

    const widthRow = make("label", "row");
    const widthLabel = make("span", "");
    const slider = make("input");
    slider.type = "range";
    slider.id = "pen-width";
    slider.min = String(MIN_PEN_WIDTH);
    slider.max = String(MAX_PEN_WIDTH);
    slider.step = "0.5";
    slider.value = String(pen.width);
    slider.addEventListener("input", () => {
      pen.width = Number(slider.value);
      drawPreview();
      apply();
    });
    widthRow.append(widthLabel, slider);

    const preview = make("div", "pen-preview");
    const line = make("span", "pen-preview-line");
    preview.append(line);
    const drawPreview = (): void => {
      widthLabel.textContent = "Thickness " + pen.width;
      line.style.height = pen.width + "px";
      line.style.background = pen.color;
    };

    this.popover.replaceChildren(make("div", "popover-title", "Pen " + (index + 1)), swatches, customRow, widthRow, preview);
    markSwatch();
    drawPreview();
    this.open = index;
    this.place(this.penButtons[index]);
  }

  private showEraserPopover(): void {
    const state = this.state;
    if (!state) return;
    const options: { mode: EraserMode; title: string; detail: string }[] = [
      { mode: "partial", title: "Rub out", detail: "Erases only what you rub over" },
      { mode: "stroke", title: "Whole stroke", detail: "One touch removes the whole line" },
    ];
    const list = make("div", "modes");
    for (const option of options) {
      const button = make("button", "mode");
      button.type = "button";
      button.classList.toggle("active", state.eraserMode === option.mode);
      button.setAttribute("aria-pressed", String(state.eraserMode === option.mode));
      button.append(make("strong", "", option.title), make("span", "", option.detail));
      button.addEventListener("click", () => {
        this.actions.setEraserMode(option.mode);
        this.closePopovers();
      });
      list.append(button);
    }
    const note = make("p", "popover-note", "The back of the pen always rubs out.");
    this.popover.replaceChildren(make("div", "popover-title", "Eraser"), list, note);
    this.open = "eraser";
    this.place(this.eraserButton);
  }

  private showRulerPopover(): void {
    const state = this.state;
    if (!state) return;
    const options: { kind: RulerKind; title: string; detail: string }[] = [
      { kind: "long", title: "Long ruler", detail: "Runs from edge to edge of the screen" },
      { kind: "short", title: "Short ruler", detail: "15 cm, with both ends in view" },
      { kind: "protractor", title: "Protractor", detail: "Half circle for marking off angles" },
    ];
    const list = make("div", "modes");
    for (const option of options) {
      const out = state.rulers[option.kind];
      const button = make("button", "mode");
      button.type = "button";
      button.classList.toggle("active", out);
      button.setAttribute("aria-pressed", String(out));
      button.append(make("strong", "", option.title), make("span", "", option.detail));
      button.addEventListener("click", () => this.actions.toggleRuler(option.kind));
      list.append(button);
    }
    const note = make("p", "popover-note", "Start a line on or beside an edge and the pen follows it.");
    this.popover.replaceChildren(make("div", "popover-title", "Rulers"), list, note);
    this.open = "rulers";
    this.place(this.rulerButton);
  }

  private showLayerPopover(): void {
    const state = this.state;
    if (!state) return;
    const actions = this.actions;
    const count = state.layers.length;

    const header = make("div", "popover-header");
    header.append(make("div", "popover-title", count === 1 ? "1 layer" : count + " layers"));
    const add = iconButton("text-button", icon(PATHS.plus, 16), "Add a layer above the current one", () =>
      actions.addLayer(),
    );
    add.append(make("span", "", "New layer"));
    header.append(add);

    // The list reads like a stack of paper: the front layer is at the top.
    const list = make("div", "layers");
    for (let i = count - 1; i >= 0; i--) {
      const layer = state.layers[i];
      const active = layer.id === state.activeLayerId;
      const row = make("div", "layer" + (active ? " active" : ""));

      const eye = iconButton(
        "mini" + (layer.visible ? "" : " off"),
        icon(layer.visible ? PATHS.eye : PATHS.eyeOff, 18),
        layer.visible ? `Hide ${layer.name}` : `Show ${layer.name}`,
        () => actions.toggleLayerVisible(layer.id),
      );
      eye.setAttribute("aria-pressed", String(!layer.visible));

      let name: HTMLElement;
      if (this.renaming === layer.id) {
        const input = make("input", "layer-rename");
        input.type = "text";
        input.id = "layer-rename";
        input.value = layer.name;
        input.maxLength = 40;
        input.setAttribute("aria-label", "Layer name");
        let done = false;
        const finish = (save: boolean): void => {
          if (done) return;
          done = true;
          this.renaming = null;
          const value = input.value.trim();
          if (save && value && value !== layer.name) actions.renameLayer(layer.id, value);
          else this.showLayerPopover();
        };
        input.addEventListener("keydown", (event) => {
          event.stopPropagation();
          if (event.key === "Enter") finish(true);
          else if (event.key === "Escape") finish(false);
        });
        input.addEventListener("blur", () => finish(true));
        queueMicrotask(() => {
          input.focus();
          input.select();
        });
        name = input;
      } else {
        const button = make("button", "layer-name", layer.name);
        button.type = "button";
        button.title = active ? "Click to rename" : `Switch to ${layer.name}`;
        button.setAttribute("aria-pressed", String(active));
        button.addEventListener("click", () => {
          if (active) {
            this.renaming = layer.id;
            this.showLayerPopover();
          } else {
            actions.selectLayer(layer.id);
          }
        });
        name = button;
      }

      const lock = iconButton(
        "mini" + (layer.locked ? " on" : ""),
        icon(layer.locked ? PATHS.lock : PATHS.unlock, 18),
        layer.locked ? `Unlock ${layer.name}` : `Lock ${layer.name}`,
        () => actions.toggleLayerLocked(layer.id),
      );
      lock.setAttribute("aria-pressed", String(layer.locked));

      const up = iconButton("mini", icon(PATHS.up, 18), `Bring ${layer.name} forward`, () => actions.moveLayer(layer.id, 1));
      up.disabled = i === count - 1;
      const down = iconButton("mini", icon(PATHS.down, 18), `Send ${layer.name} back`, () => actions.moveLayer(layer.id, -1));
      down.disabled = i === 0;

      row.append(eye, name, lock, up, down);
      list.append(row);
    }

    const footer = make("div", "popover-footer");
    const remove = make("button", "text-button danger", "Delete layer");
    remove.type = "button";
    remove.disabled = count === 1;
    remove.title = count === 1 ? "A board needs at least one layer" : "Delete the current layer and everything on it";
    remove.addEventListener("click", () => actions.deleteLayer(state.activeLayerId));
    footer.append(make("span", "popover-note", "The pen writes on the highlighted layer."), remove);

    const scroll = list.scrollTop;
    this.popover.classList.add("wide");
    this.popover.replaceChildren(header, list, ...this.blueprintRow(state), footer);
    list.scrollTop = scroll;
    this.open = "layers";
    this.place(this.layerButton);
  }

  /** The title block's switch and corner picker. Nothing at all off a blueprint, so the easter egg stays hidden. */
  private blueprintRow(state: ToolbarState): HTMLElement[] {
    if (state.theme !== "blueprint") {
      return [];
    }

    const row = make("div", "popover-footer blueprint-row");
    const toggle = make("button", "text-button" + (state.infoVisible ? " on" : ""), "Info panel");
    toggle.type = "button";
    toggle.title = state.infoVisible ? "Hide the info panel" : "Show an info panel in a corner of the board";
    toggle.setAttribute("aria-pressed", String(state.infoVisible));
    toggle.addEventListener("click", () => this.actions.toggleInfoPanel());
    row.append(toggle);

    if (!state.infoVisible) {
      return [row];
    }

    const corners = make("div", "corners");
    corners.setAttribute("role", "group");
    corners.setAttribute("aria-label", "Info panel corner");
    for (const corner of CORNERS) {
      const chosen = corner === state.infoCorner;
      const button = iconButton("mini" + (chosen ? " on" : ""), cornerIcon(corner), `Put it ${CORNER_NAMES[corner]}`, () =>
        this.actions.setInfoCorner(corner),
      );
      button.setAttribute("aria-pressed", String(chosen));
      corners.append(button);
    }
    row.append(corners);

    return [row];
  }

  /** Float the pop-up just above the menu, centred on the button that opened it. */
  private place(anchor: HTMLElement): void {
    this.popover.hidden = false;
    const anchorBox = anchor.getBoundingClientRect();
    const barBox = this.bar.getBoundingClientRect();
    const width = this.popover.offsetWidth;
    const centre = anchorBox.left + anchorBox.width / 2;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, centre - width / 2));
    this.popover.style.left = left + "px";
    this.popover.style.bottom = window.innerHeight - barBox.top + 10 + "px";
  }
}
