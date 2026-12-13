import { memo } from 'react';
import { cubicPath } from '../lib/mapGeometry';
import type { Network } from '../lib/network';
import type { MetroLine, Point } from '../types';

// Use physical segments so branches and loops keep their shape at thumbnail size.
export default memo(function LineTrace({ line, network }: { line: MetroLine; network: Network }) {
  const point = (id: string): Point => {
    const station = network.stationById.get(id)!;
    return [station.x, station.y];
  };
  const paths = network.city.segments
    .filter((edge) => edge.lineId === line.id)
    .map((edge) => {
      const points = edge.points ?? [point(edge.from), point(edge.to)];
      const path =
        edge.curve === 'cubic' ? cubicPath(points) : 'M' + points.map((p) => p.join(' ')).join('L');
      return { points, path };
    });
  const points = paths.flatMap((p) => p.points);
  if (!points.length) return null;
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  const x = Math.min(...xs),
    y = Math.min(...ys);
  const w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  const pad = Math.max(w, h, 1) * 0.045;
  return (
    <svg
      className="line-trace"
      aria-hidden="true"
      viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`}
      fill="none"
      stroke={line.color}
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths.map((p) => p.path).join(' ')} vectorEffect="non-scaling-stroke" />
    </svg>
  );
});
