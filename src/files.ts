// Files on disk, behind one interface. The browser uses its own pickers; the
// Rust app asks its shell. Callers never know which.
//
//   store.ts ──► FileGateway ──┬─► files-browser.ts  (pickers, downloads)
//                              └─► files-tauri.ts    (Rust commands)

import { browserGateway } from "./files-browser.js";
import { tauriGateway } from "./files-tauri.js";
import type { Invoke } from "./files-tauri.js";

/** One kind of file a dialog offers. Extensions carry their dot: ".board". */
export interface FileKind {
  mimeType: string;
  extensions: string[];
}

export interface FileFilter {
  description: string;
  kinds: FileKind[];
}

/**
 * Where a save goes.
 *  - "current": back to the file in use; asks, and remembers, when there is none
 *  - "ask": always asks, and remembers nothing (an export)
 */
export type SaveTarget = "current" | "ask";

export interface SaveRequest {
  data: Uint8Array;
  suggestedName: string;
  filter: FileFilter;
  target: SaveTarget;
}

export interface OpenedFile {
  name: string;
  data: Uint8Array;
  /** Make this the file that "current" saves go back to. */
  makeCurrent(): void;
}

export interface FileGateway {
  /** Resolves with the file name, or null when the person cancelled. */
  save(request: SaveRequest): Promise<string | null>;
  /** Resolves with null when the person cancelled. */
  open(filter: FileFilter): Promise<OpenedFile | null>;
  /** Drop the current file, so the next save asks. */
  forget(): void;
}

/** What the Rust shell puts on the page (`withGlobalTauri`). */
interface TauriHost {
  __TAURI__?: { core: { invoke: Invoke } };
}

/** The gateway for a host: the Rust shell when it is there, else the browser. */
export function chooseGateway(host: object): FileGateway {
  const tauri = (host as TauriHost).__TAURI__;

  if (!tauri) {
    return browserGateway;
  }

  return tauriGateway(tauri.core.invoke);
}

let gateway: FileGateway | null = null;

export function fileGateway(): FileGateway {
  gateway ??= chooseGateway(globalThis);
  return gateway;
}
