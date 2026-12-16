// Eraser geometry. Pure functions over flat point arrays (x, y, pressure, ...),
// so they can be tested without a browser and ported as they are.

/**
 * Rub a circle out of a stroke.
 *
 * Returns null when the circle does not touch the stroke. Otherwise returns
 * the pieces that are left: erasing the middle of a line gives two shorter
 * lines, erasing all of it gives an empty list.
 */
export function eraseCircle(points: number[], cx: number, cy: number, r: number): number[][] | null {
  const n = points.length / 3;
  const r2 = r * r;
  const inside = (i: number): boolean => {
    const dx = points[i * 3] - cx;
    const dy = points[i * 3 + 1] - cy;
    return dx * dx + dy * dy < r2;
  };

  if (n === 0) return null;
  if (n === 1) return inside(0) ? [] : null;

  const pieces: number[][] = [];
  let current: number[] = [];
  let touched = false;
  let isInside = inside(0);

  if (isInside) touched = true;
  else current.push(points[0], points[1], points[2]);

  for (let i = 0; i < n - 1; i++) {
    const ax = points[i * 3];
    const ay = points[i * 3 + 1];
    const ap = points[i * 3 + 2];
    const bx = points[i * 3 + 3];
    const by = points[i * 3 + 4];
    const bp = points[i * 3 + 5];

    // Where the segment a→b crosses the circle, as fractions of its length.
    const dx = bx - ax;
    const dy = by - ay;
    const fx = ax - cx;
    const fy = ay - cy;
    const qa = dx * dx + dy * dy;
    const qb = 2 * (fx * dx + fy * dy);
    const qc = fx * fx + fy * fy - r2;
    const disc = qb * qb - 4 * qa * qc;

    if (qa > 0 && disc > 0) {
      const root = Math.sqrt(disc);
      const crossings = [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)];
      for (const t of crossings) {
        if (t <= 0 || t >= 1) continue;
        touched = true;
        const px = ax + dx * t;
        const py = ay + dy * t;
        const pp = ap + (bp - ap) * t;
        if (isInside) {
          // Leaving the circle: a new piece starts here.
          current = [px, py, pp];
          isInside = false;
        } else {
          // Entering the circle: the current piece ends here.
          current.push(px, py, pp);
          pieces.push(current);
          current = [];
          isInside = true;
        }
      }
    }

    // Rounding can leave the tracked state out of step with the end point.
    const endInside = inside(i + 1);
    if (endInside !== isInside) {
      touched = true;
      if (endInside) {
        pieces.push(current);
        current = [];
      }
      isInside = endInside;
    }
    if (!isInside) current.push(bx, by, bp);
  }

  if (!touched) return null;
  pieces.push(current);
  return pieces.filter((piece) => piece.length >= 6);
}

/** Squared distance from point (px, py) to the segment a→b. */
export function distToSegmentSq(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const ex = ax + dx * t - px;
  const ey = ay + dy * t - py;
  return ex * ex + ey * ey;
}

/** True when the circle comes within `reach` of any part of the stroke's centre line. */
export function hitsStroke(points: number[], cx: number, cy: number, reach: number): boolean {
  const n = points.length / 3;
  const reach2 = reach * reach;
  if (n === 1) {
    const dx = points[0] - cx;
    const dy = points[1] - cy;
    return dx * dx + dy * dy <= reach2;
  }
  for (let i = 0; i < n - 1; i++) {
    const d = distToSegmentSq(cx, cy, points[i * 3], points[i * 3 + 1], points[i * 3 + 3], points[i * 3 + 4]);
    if (d <= reach2) return true;
  }
  return false;
}
