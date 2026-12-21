# Skyboard

A personal whiteboard for handwritten thinking notes, made for a pen on a Surface laptop.

It is written in TypeScript and runs two ways: in a browser, to try features out, and as a Rust desktop application ([Tauri](https://tauri.app)) that shows the same page in its own window. Both read and write the same board files.

## What works now

- **Endless canvas.** The pen draws. Fingers pan and pinch to zoom.
- **Four pens** in the bottom menu. Each one remembers its own colour and thickness, and they stay the same on every board. Tap a pen to pick it, tap it again to change it.
- **Pressure.** Pressing harder gives a thicker line.
- **Highlighter.** A fifth slot beside the pens, with its own colour and thickness. It tints what is under it and leaves the writing as dark as it was.
- **Two erasers.** The back of the pen rubs out part of a line, which splits it into shorter strokes. The eraser in the menu does the same, or removes a whole stroke with one touch. Tap the eraser again to switch.
- **Named layers.** The layer button in the bottom menu shows the layer you are writing on. Tap it and the list floats up: switch, add, rename, reorder, hide, lock and delete. Lock a picture's layer and you can write over it without moving it.
- **Lasso.** Circle things on the current layer to pick them up, or tap one. Drag to move, drag a corner to resize, and Delete removes them. It never picks up anything from another layer. "Move to layer" sends what is selected to a layer you choose.
- **Pictures and text.** Paste either with Ctrl+V. It lands in the middle of the screen, selected, ready to move or resize. Long text wraps.
- **Typing.** Pick the text tool and click the board to type, in the current pen's colour. Click a text box to change it; with the lasso, double tap it or press Enter. The caret lands where you click. Leaving the box or Ctrl+Enter keeps what you typed, Esc drops it. Tab indents, and Enter on a `- ` or `1. ` line starts the next list item. A box left empty is removed.
- **Text colour, size and width.** Tap a pen while a text box is open to recolour it, or select the box and pick a colour above it. Ctrl+Shift+> and Ctrl+Shift+< step the font size. Drag a side handle of a selected box to change its width: the text reflows and the font stays.
- **Sticky notes.** The note button drops a note on the current layer. A note is always on top of everything else on its layer, and what you write on it belongs to it. Draw one line from the board onto a note and the line is cut at the note's edge: move the note and the part on it comes along. Text and pictures go on a note too. Select a note and just start typing: the text begins at the note's top-left corner and wraps at its edge. Or select a note and paste, or drag something onto it. Drag it off again and it is back on the layer. The lasso can pick up single things on a note.
- **Rulers and a protractor.** The ruler button offers three: a long ruler that runs from edge to edge of the screen, a 15 cm short ruler with both ends in view, and a half-circle protractor. They are see-through and more than one can be out at once. Start a line on or beside an edge and the pen follows it, with the length shown as you draw. Round the protractor's curve the pen follows the curve and shows the angle. A tap on an edge marks a point.
- **Marks tied to the canvas.** Zoom in and a ruler's marks spread out with the drawing, so a line measured as 5 cm still measures 5 cm. One centimetre is 37.8 canvas units, which is a centimetre on screen at 100% zoom on a standard display.
- **Undo and redo**, for layers as well as ink.
- **Boards are saved as objects, not pixels.** Your work is kept in the browser as you go, and Save writes a `.board` file you can open again.
- **Export.** The export button saves the visible layers as one SVG drawing, with the pictures inside it. To get a PDF, open the SVG in a browser and print it to PDF.

Rulers are tools, not part of the board, so they are not saved with it.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run build
npm start
```

Then open http://localhost:5173 in Edge or Chrome.

`npm install` is only needed for the TypeScript compiler. `npm start` itself has no dependencies.

While working on the code, run `npm run watch` in a second terminal to rebuild on every change. `npm test` runs the tests.

## Run it as an app

You also need [Rust](https://rustup.rs) and, on Windows, the Visual Studio Build Tools with "Desktop development with C++".

```
npm run tauri dev
```

opens the app window on the page `npm start` serves, so start that first. `npm run watch` updates the window too.

```
npm run tauri build
```

makes `src-tauri/target/release/skyboard.exe` and an installer. `cargo test` in `src-tauri` runs the Rust tests.

The app keeps its own autosave, apart from the browser's. Board files open in both.

## Controls

| Input | What it does |
| --- | --- |
| Pen tip | Draw, erase or lasso, depending on the tool |
| Pen back | Rub out part of a line |
| One finger | Pan. On a ruler: slide the ruler |
| Two fingers | Pan and zoom. On a ruler: slide and turn it |
| Mouse | Same as the pen tip. Middle button or Space + drag pans |
| Scroll | Pan. Ctrl + scroll, or a touchpad pinch, zooms. Over a ruler: turn it one degree |
| Ruler handles | Drag the arrows to move a ruler, the curved arrow to turn it |
| `1` to `4` | Pick a pen |
| `H` | Highlighter |
| `E` | Eraser |
| `L` | Lasso |
| `T` | Text |
| `N` | Add a sticky note |
| `Ctrl+V` | Paste a picture or text |
| `Enter`, `F2` | Open the selected text box |
| `Ctrl+Enter` | Keep what was typed and close the text box |
| `Esc` in a text box | Drop what was typed |
| `Tab`, `Shift+Tab` in a text box | Indent, outdent |
| `Ctrl+Shift+>`, `Ctrl+Shift+<` | Bigger, smaller text |
| `Delete` | Delete what the lasso has picked up |
| `Esc` | Let go of the selection |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `Ctrl+S`, `Ctrl+O` | Save, open a board file |
| `Ctrl+0` | Back to 100% zoom |

## Board files

A `.board` file is a zip bundle. Any zip tool can open it.

```
untitled.board
├── board.json
└── images/
    └── mj3k2a-1-x9f2.png
```

`board.json` lists the layers and everything on them:

```json
{
  "format": "whiteboard-board",
  "version": 4,
  "layers": [
    {
      "id": "layer-id",
      "name": "Diagram",
      "visible": true,
      "locked": true,
      "objects": [
        { "type": "image", "id": "image-id", "x": 40, "y": 60, "width": 320, "height": 200, "src": "images/mj3k2a-1-x9f2.png" }
      ]
    },
    {
      "id": "layer-id-2",
      "name": "Notes",
      "visible": true,
      "locked": false,
      "objects": [
        { "type": "stroke", "id": "stroke-id", "color": "#1f5fd6", "width": 3, "points": [120.5, 80, 0.42, 121.75, 81.5, 0.47] },
        { "type": "text", "id": "text-id", "x": 400, "y": 90, "width": 300, "size": 18, "color": "#1b1f23", "text": "Pasted text" },
        {
          "type": "note", "id": "note-id", "x": 500, "y": 300, "width": 220, "height": 220, "color": "#fff3a6",
          "objects": [
            { "type": "stroke", "id": "stroke-id-2", "color": "#d62839", "width": 3, "points": [30, 30, 0.5, 90, 70, 0.5] },
            { "type": "stroke", "id": "stroke-id-3", "color": "#ffe14d", "width": 20, "highlight": true, "points": [20, 120, 0.5, 180, 120, 0.5] }
          ]
        }
      ]
    }
  ]
}
```

- `layers` are listed back to front, and so are the `objects` on each layer.
- All positions and sizes are in canvas units. One unit is one screen pixel at 100% zoom.
- A stroke's `points` is a flat list of `x, y, pressure` for each point. Pressure runs from 0 to 1. Its `width` is the pen thickness at normal pressure (0.5).
- An image's `src` is the path of its picture file inside the bundle.
- A text box wraps to its `width`. Its height follows from the text, and `size` is the font size.
- A stroke with `"highlight": true` is highlighter: one even width whatever the pressure, see-through, and it darkens what is under it.
- A sticky note holds what is on it in `objects`: strokes, text and images, but not other notes. Their positions are measured from the note's top-left corner, which is why they move with it. Notes are drawn after everything else on their layer, and cut off whatever hangs over their edge.

Older boards still open. Version 1 was a plain `.board.json` file with strokes only, version 2 added pictures and the bundle, and version 3 added text and sticky notes that held ink only.

## Code

```
index.html          the page and its styles
serve.mjs           a small local file server
src/main.ts         state, pen and touch input, layers, typing, undo, autosave
src/toolbar.ts      the bottom menu and its pop-ups
src/render.ts       drawing strokes, pictures and the canvas
src/erase.ts        eraser geometry
src/transform.ts    moving and resizing, and what a lasso catches
src/text-edit.ts    what Tab and Enter do in a text box
src/split.ts        cutting a stroke at the edge of a sticky note
src/ruler-geometry.ts  where rulers are, what the pen snaps to, how they turn
src/ruler-draw.ts   drawing the rulers and the protractor
src/export.ts       the board as an SVG drawing
src/store.ts        pen settings, autosave and board files
src/files.ts        files on disk: one interface, picked by where the page runs
src/files-browser.ts   ...through the browser's file pickers
src/files-tauri.ts  ...through the Rust app
src/zip.ts          reading and writing the bundle
src/view.ts         pan and zoom
src/types.ts        the board file format
scripts/stage-web.mjs  gathers the page for the Rust app to embed
src-tauri/          the Rust app: its window, file dialogs, reading and writing
test/               tests for the eraser, the lasso, sticky notes, rulers, export, the bundle and files
```
