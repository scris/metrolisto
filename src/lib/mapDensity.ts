import type { Station } from '../types';

// Cache a local distance in map units. Panning should never change a station's
// appearance, and zooming only needs to convert this distance to screen pixels.
export function lightingRadius(stations: Station[], lit: Set<string>) {
  const radius = new Map<string, number>();
  const neighbours = 8;
  if (lit.size < neighbours) return radius;
  const lights = stations.filter((s) => lit.has(s.id));
  for (const station of stations) {
    const distances = lights.map((s) => (s.x - station.x) ** 2 + (s.y - station.y) ** 2);
    distances.sort((a, b) => a - b);
    radius.set(station.id, Math.sqrt(distances[neighbours - 1]));
  }
  return radius;
}

export function lightingDensity(radius: number | undefined, scale: number) {
  if (radius === undefined) return 0;
  const pixels = radius / scale;
  return Math.max(0, Math.min(1, (225 - pixels) / 110));
}
