// Gather what the Rust app embeds into web/: the page and the compiled
// scripts. Tauri embeds one whole folder, and the project root also holds
// node_modules/ and src-tauri/.
//
//   node scripts/stage-web.mjs      (after tsc)

import { cp, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const staged = root + "web/";

const isFolder = (path) => !path.includes(".");
const isScript = (path) => path.endsWith(".js");

await rm(staged, { recursive: true, force: true });
await mkdir(staged);
await cp(root + "index.html", staged + "index.html");
await cp(root + "dist", staged + "dist", {
  recursive: true,
  filter: (source) => isFolder(source.slice(root.length)) || isScript(source),
});

console.log("Staged the page in web/");
