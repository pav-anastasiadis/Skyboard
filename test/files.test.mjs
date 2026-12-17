import assert from "node:assert/strict";
import { test } from "node:test";
import { chooseGateway } from "../dist/files.js";
import { browserGateway } from "../dist/files-browser.js";
import { tauriGateway } from "../dist/files-tauri.js";

const FILTER = {
  description: "Whiteboard board",
  kinds: [
    { mimeType: "application/zip", extensions: [".board"] },
    { mimeType: "application/json", extensions: [".json"] },
  ],
};
const DATA = new Uint8Array([1, 2, 3]);

/** A stand-in for the Rust shell: records each call and answers from `replies`. */
function fakeShell(replies) {
  const calls = [];
  const invoke = async (command, args, options) => {
    calls.push({ command, args, options });
    return replies[command];
  };
  return { calls, invoke };
}

const saveRequest = (target) => ({ data: DATA, suggestedName: "untitled.board", filter: FILTER, target });

test("a plain page gets the browser gateway", () => {
  assert.equal(chooseGateway({}), browserGateway);
});

test("a page inside the Rust shell talks to the shell", async () => {
  const shell = fakeShell({ pick_save_path: null });
  const gateway = chooseGateway({ __TAURI__: { core: { invoke: shell.invoke } } });

  assert.notEqual(gateway, browserGateway);
  await gateway.save(saveRequest("ask"));
  assert.equal(shell.calls[0].command, "pick_save_path");
});

test("a save asks once, then goes back to the same file", async () => {
  const shell = fakeShell({ pick_save_path: { id: 7, name: "notes.board" } });
  const gateway = tauriGateway(shell.invoke);

  assert.equal(await gateway.save(saveRequest("current")), "notes.board");
  assert.equal(await gateway.save(saveRequest("current")), "notes.board");

  assert.deepEqual(
    shell.calls.map((call) => call.command),
    ["pick_save_path", "write_file", "write_file"],
  );
});

test("the dialog gets extensions without their dots", async () => {
  const shell = fakeShell({ pick_save_path: null });

  await tauriGateway(shell.invoke).save(saveRequest("ask"));

  assert.deepEqual(shell.calls[0].args, {
    suggestedName: "untitled.board",
    filter: { description: "Whiteboard board", extensions: ["board", "json"] },
  });
});

test("the bytes go raw, with the file id in a header", async () => {
  const shell = fakeShell({ pick_save_path: { id: 7, name: "notes.board" } });

  await tauriGateway(shell.invoke).save(saveRequest("ask"));

  const write = shell.calls[1];
  assert.equal(write.args, DATA);
  assert.deepEqual(write.options, { headers: { "x-file-id": "7" } });
});

test("a cancelled save writes nothing", async () => {
  const shell = fakeShell({ pick_save_path: null });

  assert.equal(await tauriGateway(shell.invoke).save(saveRequest("current")), null);
  assert.equal(shell.calls.length, 1);
});

test("an export does not become the current file", async () => {
  const shell = fakeShell({ pick_save_path: { id: 3, name: "board.svg" } });
  const gateway = tauriGateway(shell.invoke);

  await gateway.save(saveRequest("ask"));
  await gateway.save(saveRequest("current"));

  const asks = shell.calls.filter((call) => call.command === "pick_save_path");
  assert.equal(asks.length, 2);
});

test("an opened file is read by its id", async () => {
  const shell = fakeShell({ pick_open_file: { id: 4, name: "old.board" }, read_file: DATA.buffer });

  const opened = await tauriGateway(shell.invoke).open(FILTER);

  assert.equal(opened.name, "old.board");
  assert.deepEqual(opened.data, DATA);
  assert.deepEqual(shell.calls[1], { command: "read_file", args: { id: 4 }, options: undefined });
});

test("an opened file takes saves only once it is made current", async () => {
  const shell = fakeShell({
    pick_open_file: { id: 4, name: "old.board" },
    read_file: DATA.buffer,
    pick_save_path: { id: 9, name: "new.board" },
  });
  const gateway = tauriGateway(shell.invoke);
  const opened = await gateway.open(FILTER);

  assert.equal(await gateway.save(saveRequest("ask")), "new.board");

  opened.makeCurrent();
  assert.equal(await gateway.save(saveRequest("current")), "old.board");

  gateway.forget();
  assert.equal(await gateway.save(saveRequest("current")), "new.board");
});

test("a cancelled open resolves with null", async () => {
  const shell = fakeShell({ pick_open_file: null });

  assert.equal(await tauriGateway(shell.invoke).open(FILTER), null);
  assert.equal(shell.calls.length, 1);
});
