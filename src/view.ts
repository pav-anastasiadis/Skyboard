// The viewport: which part of the endless canvas is on screen.
// screen = (canvas - origin) * zoom

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 8;

export class View {
  /** Canvas coordinates of the screen's top-left corner. */
  x = 0;
  y = 0;
  zoom = 1;

  toCanvas(screenX: number, screenY: number): [number, number] {
    return [screenX / this.zoom + this.x, screenY / this.zoom + this.y];
  }

  /** Move the view by a distance measured in screen pixels. */
  panBy(dx: number, dy: number): void {
    this.x -= dx / this.zoom;
    this.y -= dy / this.zoom;
  }

  /** Zoom by `factor`, keeping the canvas point under (screenX, screenY) fixed. */
  zoomAt(screenX: number, screenY: number, factor: number): void {
    const [cx, cy] = this.toCanvas(screenX, screenY);
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom * factor));
    this.x = cx - screenX / this.zoom;
    this.y = cy - screenY / this.zoom;
  }

  set(x: number, y: number, zoom: number): void {
    this.x = x;
    this.y = y;
    this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
  }
}
