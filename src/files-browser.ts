// Files through the browser. The File System Access API lets Save write back
// to the same file. Chromium browsers (Edge, Chrome) have it; elsewhere Save
// downloads a copy instead.

import type { FileFilter, FileGateway, OpenedFile, SaveRequest } from "./files.js";

interface FileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}

interface PickerWindow {
  showSaveFilePicker?: (options: object) => Promise<FileHandle>;
  showOpenFilePicker?: (options: object) => Promise<FileHandle[]>;
}

const REVOKE_DELAY_MS = 1000;

let currentFile: FileHandle | null = null;

function isCancel(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

/** The filter in the shape the pickers take. */
function pickerTypes(filter: FileFilter): object[] {
  const accept = Object.fromEntries(filter.kinds.map((kind) => [kind.mimeType, kind.extensions]));
  return [{ description: filter.description, accept }];
}

function download(content: Blob, name: string): string {
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
  return name;
}

/** The handle a save writes to: the current file, or one the person picks. */
async function saveHandle(request: SaveRequest, picker: PickerWindow): Promise<FileHandle> {
  if (request.target === "current" && currentFile) {
    return currentFile;
  }

  const handle = await picker.showSaveFilePicker!({
    suggestedName: request.suggestedName,
    types: pickerTypes(request.filter),
  });

  if (request.target === "current") {
    currentFile = handle;
  }

  return handle;
}

async function save(request: SaveRequest): Promise<string | null> {
  const content = new Blob([request.data as BlobPart], { type: request.filter.kinds[0].mimeType });
  const picker = window as unknown as PickerWindow;

  if (!picker.showSaveFilePicker) {
    return download(content, request.suggestedName);
  }

  try {
    const handle = await saveHandle(request, picker);
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
    return handle.name;
  } catch (error) {
    if (isCancel(error)) {
      return null;
    }
    throw error;
  }
}

/** Ask with a plain file input, for browsers without the pickers. */
function inputFile(filter: FileFilter): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = filter.kinds.flatMap((kind) => kind.extensions).join(",");
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

async function pickedFile(filter: FileFilter, picker: PickerWindow): Promise<FileHandle | null> {
  try {
    const [handle] = await picker.showOpenFilePicker!({ types: pickerTypes(filter) });
    return handle;
  } catch (error) {
    if (isCancel(error)) {
      return null;
    }
    throw error;
  }
}

async function open(filter: FileFilter): Promise<OpenedFile | null> {
  const picker = window as unknown as PickerWindow;
  let handle: FileHandle | null = null;
  let file: File | null;

  if (picker.showOpenFilePicker) {
    handle = await pickedFile(filter, picker);
    file = handle ? await handle.getFile() : null;
  } else {
    file = await inputFile(filter);
  }

  if (!file) {
    return null;
  }

  return {
    name: file.name,
    data: new Uint8Array(await file.arrayBuffer()),
    makeCurrent() {
      currentFile = handle;
    },
  };
}

export const browserGateway: FileGateway = {
  save,
  open,
  forget() {
    currentFile = null;
  },
};
