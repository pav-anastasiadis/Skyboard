// The bottom menu: four pens, the eraser, undo and redo, zoom, and board files.

import type { EraserMode, PenSlot, Tool } from "./types.js";

export interface ToolbarState {
  pens: PenSlot[];
  activePen: number;
  tool: Tool;
  eraserMode: EraserMode;
  zoom: number;
  canUndo: boolean;
  canRedo: boolean;
}

export interface ToolbarActions {
  selectPen(index: number): void;
  changePen(index: number, pen: PenSlot): void;
  selectEraser(): void;
  setEraserMode(mode: EraserMode): void;
  undo(): void;
  redo(): void;
  resetZoom(): void;
  newBoard(): void;
  openBoard(): void;
  saveBoard(): void;
}

export const SWATCHES = [
  "#1b1f23", "#5f6b7a", "#1f5fd6", "#0d8fb8", "#1a8f4c", "#7a9a12",
  "#e0a100", "#e8590c", "#d62839", "#c2255c", "#7b3fc4", "#8a5a2b",
];
export const MIN_PEN_WIDTH = 1;
export const MAX_PEN_WIDTH = 16;

const icon = (paths: string): string =>
  `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

const ICONS = {
  eraser: icon('<path d="M8.5 19.5 3.8 14.8a1.6 1.6 0 0 1 0-2.3l8.7-8.7a1.6 1.6 0 0 1 2.3 0l5.4 5.4a1.6 1.6 0 0 1 0 2.3l-8 8z"/><path d="m8.6 8.9 6.5 6.5"/><path d="M8.5 19.5H20"/>'),
  undo: icon('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: icon('<path d="m15 14 5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  newBoard: icon('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 12v6M9 15h6"/>'),
  open: icon('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  save: icon('<path d="M5 3h11l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v6h8V3"/><path d="M7 21v-7h10v7"/>'),
};

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function iconButton(html: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = make("button", "tool");
  button.type = "button";
  button.innerHTML = html;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

export class Toolbar {
  private state: ToolbarState | null = null;
  private readonly bar: HTMLElement;
  private readonly popover: HTMLElement;
  private readonly penButtons: HTMLButtonElement[] = [];
  private readonly penDots: HTMLElement[] = [];
  private readonly eraserButton: HTMLButtonElement;
  private readonly undoButton: HTMLButtonElement;
  private readonly redoButton: HTMLButtonElement;
  private readonly zoomButton: HTMLButtonElement;
  /** Which popover is open: a pen index, "eraser", or nothing. */
  private open: number | "eraser" | null = null;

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

    this.bar.append(make("span", "divider"));
    this.eraserButton = iconButton(ICONS.eraser, "Eraser (E). Click again for its modes.", () => this.onEraserClick());
    this.bar.append(this.eraserButton);

    this.bar.append(make("span", "divider"));
    this.undoButton = iconButton(ICONS.undo, "Undo (Ctrl+Z)", () => actions.undo());
    this.redoButton = iconButton(ICONS.redo, "Redo (Ctrl+Y)", () => actions.redo());
    this.bar.append(this.undoButton, this.redoButton);

    this.bar.append(make("span", "divider"));
    this.zoomButton = make("button", "tool zoom");
    this.zoomButton.type = "button";
    this.zoomButton.title = "Zoom. Click to go back to 100%.";
    this.zoomButton.addEventListener("click", () => actions.resetZoom());
    this.bar.append(this.zoomButton);

    this.bar.append(make("span", "divider"));
    this.bar.append(
      iconButton(ICONS.newBoard, "New board", () => actions.newBoard()),
      iconButton(ICONS.open, "Open a board file (Ctrl+O)", () => actions.openBoard()),
      iconButton(ICONS.save, "Save the board to a file (Ctrl+S)", () => actions.saveBoard()),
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
      this.penDots[i].style.background = pen.color;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
      const label = `Pen ${i + 1} (${i + 1})` + (active ? ". Click again to change it." : "");
      button.title = label;
      button.setAttribute("aria-label", label);
    });
    const erasing = state.tool === "eraser";
    this.eraserButton.classList.toggle("active", erasing);
    this.eraserButton.setAttribute("aria-pressed", String(erasing));
    this.undoButton.disabled = !state.canUndo;
    this.redoButton.disabled = !state.canRedo;
    this.zoomButton.textContent = Math.round(state.zoom * 100) + "%";
  }

  closePopovers(): void {
    if (this.open === null) return;
    this.open = null;
    this.popover.hidden = true;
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
    let pen = { ...state.pens[index] };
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

  /** Float the popover just above the menu, centred on the button that opened it. */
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
