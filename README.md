# Whiteboard

A personal whiteboard for handwritten thinking notes, made for a pen on a Surface laptop.

This is the web version, built to try the features out. A native Rust version follows once they have settled. The board file format is shared, so boards made here will open there.

## What works now

This is the first slice: the canvas, the pens and the eraser.

- **Endless canvas.** The pen draws. Fingers pan and pinch to zoom.
- **Four pens** in the bottom menu. Each one remembers its own colour and thickness, and they stay the same on every board. Tap a pen to pick it, tap it again to change it.
- **Pressure.** Pressing harder gives a thicker line.
- **Two erasers.** The back of the pen rubs out part of a line, which splits it into shorter strokes. The eraser in the menu does the same, or removes a whole stroke with one touch. Tap the eraser again to switch.
- **Undo and redo.**
- **Boards are saved as strokes, not pixels.** Your work is kept in the browser as you go, and Save writes a `.board.json` file you can open again.

Still to come: named layers, the lasso, pasted text and images, the rulers and the protractor.

## Run it

You need [Node.js](https://nodejs.org) 20 or newer.

```
npm install
npm run build
npm start
```

Then open http://localhost:5173 in Edge or Chrome.

`npm install` is only needed for the TypeScript compiler. `npm start` itself has no dependencies.

While working on the code, run `npm run watch` in a second terminal to rebuild on every change. `npm test` runs the eraser tests.

## Controls

| Input | What it does |
| --- | --- |
| Pen tip | Draw, or erase when the eraser is selected |
| Pen back | Rub out part of a line |
| One finger | Pan |
| Two fingers | Pan and zoom |
| Mouse | Draw. Middle button or Space + drag pans |
| Scroll | Pan. Ctrl + scroll, or a touchpad pinch, zooms |
| `1` to `4` | Pick a pen |
| `E` | Eraser |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo |
| `Ctrl+S`, `Ctrl+O` | Save, open a board file |
| `Ctrl+0` | Back to 100% zoom |

## Board files

A board is one JSON file. Everything on it is an object that sits on a layer.

```json
{
  "format": "whiteboard-board",
  "version": 1,
  "layers": [
    {
      "id": "layer-id",
      "name": "Layer 1",
      "objects": [
        {
          "type": "stroke",
          "id": "stroke-id",
          "color": "#1f5fd6",
          "width": 3,
          "points": [120.5, 80, 0.42, 121.75, 81.5, 0.47]
        }
      ]
    }
  ]
}
```

- `layers` are listed bottom first. There is one layer until the layers slice is built.
- `points` is a flat list of `x, y, pressure` for each point. `x` and `y` are in canvas units, and one unit is one screen pixel at 100% zoom. Pressure runs from 0 to 1.
- `width` is the pen thickness in canvas units at normal pressure (0.5).

When images arrive, a board becomes a zip bundle that holds this JSON with the image files beside it.

## Code

```
index.html        the page and its styles
serve.mjs         a small local file server
src/main.ts       state, pen and touch input, undo, autosave
src/toolbar.ts    the bottom menu and its pop-ups
src/render.ts     drawing strokes and the canvas
src/erase.ts      eraser geometry, with tests in test/
src/store.ts      pen settings, autosave and board files
src/view.ts       pan and zoom
src/types.ts      the board file format
```
