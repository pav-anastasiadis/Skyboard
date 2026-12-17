// A blueprint's title block on screen: label and value rows that are typed
// straight into, in one corner of the board. It stays put while the board
// pans and zooms under it.

import {
  BLUEPRINT_INK,
  BLUEPRINT_PAPER,
  INFO_FONT,
  INFO_LINE_HEIGHT,
  INFO_WIDTH,
  layoutInfo,
  MAX_INFO_ROWS,
  MAX_INFO_TEXT,
} from "./blueprint.js";
import type { InfoPanel, InfoRow } from "./types.js";

export interface InfoPanelActions {
  change(info: InfoPanel): void;
}

const NEW_ROW: InfoRow = { label: "Label", value: "" };

export class InfoPanelView {
  private info: InfoPanel | null = null;
  /** What is on screen, so a refresh that changes nothing leaves the field being typed in alone. */
  private shown = "";

  constructor(
    private readonly root: HTMLElement,
    private readonly actions: InfoPanelActions,
  ) {
    root.style.width = INFO_WIDTH + "px";
    root.style.background = BLUEPRINT_PAPER;
    root.style.color = BLUEPRINT_INK;
    root.style.fontFamily = INFO_FONT;
  }

  /** Show this title block, or nothing when `info` is null. */
  update(info: InfoPanel | null): void {
    const next = JSON.stringify(info);
    if (next === this.shown) {
      return;
    }

    this.info = info;
    this.shown = next;
    this.root.hidden = info === null;
    if (!info) {
      this.root.replaceChildren();
      return;
    }

    this.root.className = info.corner;
    this.build(info);
  }

  private build(info: InfoPanel): void {
    const cells = document.createElement("div");
    cells.className = "info-cells";

    layoutInfo(info.rows).forEach((cell, index) => {
      const box = document.createElement("div");
      box.className = "info-cell" + (cell.wide ? " wide" : "");
      box.style.height = INFO_LINE_HEIGHT + "px";

      const label = this.field("info-label", cell.row.label, "Label", (text) => this.setRow(index, { label: text }));
      const value = this.field("info-value", cell.row.value, "Value", (text) => this.setRow(index, { value: text }));
      box.append(label, value);

      // The block keeps at least its title.
      if (info.rows.length > 1) {
        box.append(this.button("info-remove", "×", `Remove ${cell.row.label || "this row"}`, () => this.removeRow(index)));
      }
      cells.append(box);
    });

    this.root.replaceChildren(cells);
    if (info.rows.length < MAX_INFO_ROWS) {
      this.root.append(this.button("info-add", "+ Add row", "Add a row", () => this.addRow()));
    }
  }

  private field(className: string, text: string, hint: string, save: (text: string) => void): HTMLInputElement {
    const input = document.createElement("input");
    input.type = "text";
    input.className = className;
    input.value = text;
    input.maxLength = MAX_INFO_TEXT;
    input.placeholder = hint;
    input.spellcheck = false;
    input.setAttribute("aria-label", hint);

    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === "Escape") {
        input.blur();
      }
    });
    input.addEventListener("change", () => save(input.value.trim()));

    return input;
  }

  private button(className: string, text: string, label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = text;
    button.title = label;
    button.setAttribute("aria-label", label);
    button.addEventListener("click", onClick);

    return button;
  }

  /** Typed text is already on screen, so only the record of it changes: the fields are not rebuilt. */
  private setRow(index: number, change: Partial<InfoRow>): void {
    if (!this.info) {
      return;
    }

    const rows = this.info.rows.map((row, i) => (i === index ? { ...row, ...change } : row));
    const info = { ...this.info, rows };
    this.info = info;
    this.shown = JSON.stringify(info);
    this.actions.change(info);
  }

  private removeRow(index: number): void {
    if (!this.info) {
      return;
    }

    this.actions.change({ ...this.info, rows: this.info.rows.filter((_, i) => i !== index) });
  }

  private addRow(): void {
    if (!this.info) {
      return;
    }

    this.actions.change({ ...this.info, rows: [...this.info.rows, { ...NEW_ROW }] });

    // Go straight to the new row's label, ready to be typed over.
    const labels = this.root.querySelectorAll<HTMLInputElement>(".info-label");
    const last = labels[labels.length - 1];
    last?.focus();
    last?.select();
  }
}
