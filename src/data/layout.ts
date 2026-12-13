import type { Point } from '../types';

export type Bend = [number, number, number?];

const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// A tangent fillet at each guide point. Sample the arc to sub-pixel precision so the
// same polyline can be split at stops, highlighted and measured for label clearance.
export function rounded(start: Point, bends: Bend[], end: Point): Point[] {
  const path = [start];
  const vertices = [start, ...bends, end];
  for (const [i, [x, y, radius = 40]] of bends.entries()) {
    const a = vertices[i],
      b = vertices[i + 2];
    const incoming = Math.atan2(y - a[1], x - a[0]);
    const outgoing = Math.atan2(b[1] - y, b[0] - x);
    const delta = outgoing - incoming;
    const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
    if (Math.abs(turn) < 0.001) continue;
    const tangent = Math.tan(Math.abs(turn) / 2);
    const trim = Math.min(
      radius * tangent,
      Math.hypot(x - a[0], y - a[1]) * (i ? 0.5 : 0.95),
      Math.hypot(b[0] - x, b[1] - y) * (i + 1 < bends.length ? 0.5 : 0.95),
    );
    const r = (Math.sign(turn) * trim) / tangent;
    const cx = x - trim * Math.cos(incoming) - r * Math.sin(incoming);
    const cy = y - trim * Math.sin(incoming) + r * Math.cos(incoming);
    const steps = Math.ceil(Math.abs(turn) / (Math.PI / 24));
    for (let j = 0; j <= steps; j++) {
      const angle = incoming + (turn * j) / steps;
      path.push([cx + r * Math.sin(angle), cy - r * Math.cos(angle)]);
    }
  }
  path.push(end);
  return path;
}

// Split by distance along the track, not by point index (curves have more samples).
export function split(path: Point[], count: number): Point[][] {
  if (!Number.isSafeInteger(count) || count < 1 || path.length < 2)
    throw new RangeError('Invalid path or section count');
  const lengths = path.slice(1).map((p, i) => distance(path[i], p));
  const step = lengths.reduce((sum, n) => sum + n, 0) / count;
  if (!step) throw new RangeError('Cannot split a zero-length path');
  const sections: Point[][] = [];
  let section = [path[0]],
    travelled = 0;
  for (const [i, length] of lengths.entries()) {
    const [a, b] = [path[i], path[i + 1]];
    while (sections.length < count - 1 && (sections.length + 1) * step <= travelled + length) {
      const t = ((sections.length + 1) * step - travelled) / length;
      const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      section.push(p);
      sections.push(section);
      section = [p];
    }
    if (distance(section.at(-1)!, b) > 0.0001) section.push(b);
    travelled += length;
  }
  sections.push(section);
  return sections;
}
