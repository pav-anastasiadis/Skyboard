// Files through the Rust shell (src-tauri/src/files.rs). Rust shows the
// dialogs and touches the disk. The page gets an id for each file the person
// picked, never a path, and can read or write only those.

import type { FileFilter, FileGateway, OpenedFile, SaveRequest } from "./files.js";

/** Tauri's `invoke`. A Uint8Array as `args` travels as raw bytes, not JSON. */
export type Invoke = (
  command: string,
  args?: unknown,
  options?: { headers: Record<string, string> },
) => Promise<unknown>;

/** A file the person picked in a native dialog. */
interface PickedFile {
  id: number;
  name: string;
}

// Raw bytes fill the whole message body, so the id rides in a header.
const FILE_ID_HEADER = "x-file-id";

/** The filter as the native dialog takes it: extensions without the dot. */
function nativeFilter(filter: FileFilter): { description: string; extensions: string[] } {
  const extensions = filter.kinds.flatMap((kind) => kind.extensions).map((extension) => extension.replace(/^\./, ""));
  return { description: filter.description, extensions };
}

export function tauriGateway(invoke: Invoke): FileGateway {
  let currentFile: PickedFile | null = null;

  /** The file a save writes to: the current one, or one the person picks. */
  async function saveTarget(request: SaveRequest): Promise<PickedFile | null> {
    if (request.target === "current" && currentFile) {
      return currentFile;
    }

    const picked = (await invoke("pick_save_path", {
      suggestedName: request.suggestedName,
      filter: nativeFilter(request.filter),
    })) as PickedFile | null;

    if (picked && request.target === "current") {
      currentFile = picked;
    }

    return picked;
  }

  async function save(request: SaveRequest): Promise<string | null> {
    const file = await saveTarget(request);

    if (!file) {
      return null;
    }

    await invoke("write_file", request.data, { headers: { [FILE_ID_HEADER]: String(file.id) } });
    return file.name;
  }

  async function open(filter: FileFilter): Promise<OpenedFile | null> {
    const file = (await invoke("pick_open_file", { filter: nativeFilter(filter) })) as PickedFile | null;

    if (!file) {
      return null;
    }

    const bytes = (await invoke("read_file", { id: file.id })) as ArrayBuffer;

    return {
      name: file.name,
      data: new Uint8Array(bytes),
      makeCurrent() {
        currentFile = file;
      },
    };
  }

  return {
    save,
    open,
    forget() {
      currentFile = null;
    },
  };
}
