// Cutting a stroke where it crosses the edge of a sticky note, so the part on
// the note can belong to the note. Pure functions over flat point arrays
// (x, y, pressure, ...).

export interface SplitResult {
  /** The pieces that lie on the rectangle. */
  inside: number[][];
  /** The pieces that lie off it. */
  outside: number[][];
}

/** The part of segment a→b that lies in the rectangle, as fractions of its length, or null. */
function clip(
  ax: number, ay: number, bx: number, by: number,
  x0: number, y0: number, x1: number, y1: number,
): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const edges: [number, number][] = [
    [-dx, ax - x0],
    [dx, x1 - ax],
    [-dy, ay - y0],
    [dy, y1 - ay],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return [t0, t1];
}

/**
 * Split a stroke along the edges of a rectangle. A cut adds the same point to
 * the piece on each side, so the two still meet and the line looks unbroken.
 */
export function splitByRect(points: number[], x0: number, y0: number, x1: number, y1: number): SplitResult {
  const result: SplitResult = { inside: [], outside: [] };
  const n = points.length / 3;
  if (n === 0) return result;
  const isIn = (x: number, y: number): boolean => x >= x0 && x <= x1 && y >= y0 && y <= y1;

  if (n === 1) {
    (isIn(points[0], points[1]) ? result.inside : result.outside).push(points.slice());
    return result;
  }

  let current: number[] = [points[0], points[1], points[2]];
  let currentIn = isIn(points[0], points[1]);
  const finish = (): void => {
    if (current.length >= 6) (currentIn ? result.inside : result.outside).push(current);
  };

  for (let i = 0; i < n - 1; i++) {
    const ax = points[i * 3];
    const ay = points[i * 3 + 1];
    const ap = points[i * 3 + 2];
    const bx = points[i * 3 + 3];
    const by = points[i * 3 + 4];
    const bp = points[i * 3 + 5];

    const span = clip(ax, ay, bx, by, x0, y0, x1, y1);
    if (span && span[1] - span[0] > 1e-9) {
      const cuts: number[] = [];
      if (!currentIn && span[0] > 0) cuts.push(span[0]); // the line comes onto the rectangle
      if (!isIn(bx, by) && span[1] < 1) cuts.push(span[1]); // and leaves it again
      for (const t of cuts) {
        const px = ax + (bx - ax) * t;
        const py = ay + (by - ay) * t;
        const pp = ap + (bp - ap) * t;
        current.push(px, py, pp);
        finish();
        current = [px, py, pp];
        currentIn = !currentIn;
      }
    }

    // Rounding at an edge can leave the tracked side out of step with the end point.
    const endIn = isIn(bx, by);
    if (endIn !== currentIn && !(span && span[1] - span[0] > 1e-9)) {
      finish();
      current = [];
      currentIn = endIn;
    }
    current.push(bx, by, bp);
    if (endIn !== currentIn) {
      finish();
      current = [bx, by, bp];
      currentIn = endIn;
    }
  }
  finish();
  return result;
}
