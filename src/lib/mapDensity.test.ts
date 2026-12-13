import { describe, expect, it } from 'vitest';
import type { Station } from '../types';
import { lightingDensity, lightingRadius } from './mapDensity';

const stations: Station[] = Array.from({ length: 10 }, (_, i) => ({
  id: String(i),
  names: [{ language: 'en', value: String(i) }],
  x: i === 9 ? 900 : i * 12,
  y: 0,
}));

describe('map lighting density', () => {
  it('preserves the original styling with only a few visits', () => {
    const radii = lightingRadius(stations, new Set(['1', '2']));
    expect(lightingDensity(radii.get('1'), 10)).toBe(0);
  });

  it('softens a cluster without changing a distant station in the same city', () => {
    const radii = lightingRadius(stations, new Set(stations.map((s) => s.id)));
    expect(lightingDensity(radii.get('2'), 1)).toBe(1);
    expect(lightingDensity(radii.get('9'), 1)).toBe(0);
  });

  it('brings back detail progressively as the map zooms in', () => {
    expect(lightingDensity(170, 2)).toBe(1);
    expect(lightingDensity(170, 1)).toBeCloseTo(0.5);
    expect(lightingDensity(170, 0.5)).toBe(0);
  });
});
