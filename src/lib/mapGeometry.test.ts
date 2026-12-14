import { describe, expect, it } from 'vitest';
import { cities } from '../data';
import type { CityData, Point } from '../types';
import example from '../../docs/city.example.json';
import { mergedStops, stationMarkerDistance, stationSpans } from './mapGeometry';

describe('parallel station markers', () => {
  it('keeps every Paris interchange on a straight marker without branches', () => {
    const city = cities.find((c) => c.id === 'paris')!;
    for (const span of stationSpans(city).values()) expect(span.padding).toBeLessThan(0.5);
    expect(stationSpans(city).get('paris-rosny-bois-perrier')!.length).toBeCloseTo(28);
    expect(stationSpans(city).get('paris-gare-de-lyon')!.length).toBeGreaterThan(90);
  });

  it('hit-tests both ends, sides and rounded caps of a long interchange', () => {
    const city = cities.find((c) => c.id === 'paris')!;
    const station = city.stations.find((s) => s.id === 'paris-gare-de-lyon')!;
    const span = stationSpans(city).get(station.id)!;
    const dx = (span.to[0] - span.from[0]) / span.length,
      dy = (span.to[1] - span.from[1]) / span.length;
    for (const point of [
      span.from,
      span.to,
      [span.from[0] - dx * 10, span.from[1] - dy * 10],
      [span.to[0] + dx * 10, span.to[1] + dy * 10],
      [span.center[0] - dy * 10, span.center[1] + dx * 10],
    ] as Point[])
      expect(stationMarkerDistance(station, span, point)).toBeLessThan(15.8);
    expect(
      stationMarkerDistance(station, span, [span.to[0] + dx * 20, span.to[1] + dy * 20]),
    ).toBeGreaterThan(15.8);
  });

  it('hit-tests an offset single-line marker at its drawing position', () => {
    const city = structuredClone(example) as CityData;
    const station = city.stations[0];
    city.segments = [
      {
        ...city.segments[0],
        points: [
          [station.x + 60, station.y],
          [1000, 900],
        ],
      },
    ];
    const span = stationSpans(city).get(station.id)!;
    expect(stationMarkerDistance(station, span, span.center)).toBe(0);
    expect(stationMarkerDistance(station, span, [station.x, station.y])).toBe(60);
  });

  it.each([
    'london',
    'guangzhou',
    'hangzhou',
    'shanghai',
    'valencia',
    'malaga',
    'paris',
    'stockholm',
    'suzhou',
  ])('%s: encloses the drawing endpoints at shared stops and branches', (id) => {
    const city = cities.find((c) => c.id === id)!;
    const spans = stationSpans(city);
    expect(spans.size).toBeGreaterThan(0);
    for (const edge of city.segments) {
      for (const [station, point] of [
        [edge.from, edge.points?.[0]],
        [edge.to, edge.points?.at(-1)],
      ] as const) {
        const span = spans.get(station);
        if (!span || !point) continue;
        const dx = span.to[0] - span.from[0],
          dy = span.to[1] - span.from[1];
        const px = point[0] - span.from[0],
          py = point[1] - span.from[1];
        const along = span.length
          ? Math.max(0, Math.min(span.length, (dx * px + dy * py) / span.length))
          : 0;
        const distance = Math.hypot(
          px - (span.length ? (dx * along) / span.length : 0),
          py - (span.length ? (dy * along) / span.length : 0),
        );
        expect(distance).toBeLessThanOrEqual(span.padding + 0.001);
      }
    }
  });

  it.each([
    'shanghai',
    'guangzhou',
    'hangzhou',
    'harbin',
    'london',
    'amsterdam',
    'lisbon',
    'valencia',
    'malaga',
    'paris',
    'stockholm',
  ])('%s: draws no line through a stop it does not serve', (id) => {
    const city = cities.find((c) => c.id === id)!;
    const anchors = new Map(city.stations.map((s) => [s.id, [s.x, s.y] as Point]));
    const markers = new Map(city.stations.map((s) => [s.id, [] as Point[]]));
    const path = (edge: CityData['segments'][number]) =>
      edge.points ?? [anchors.get(edge.from)!, anchors.get(edge.to)!];
    for (const edge of city.segments) {
      markers.get(edge.from)!.push(path(edge)[0]);
      markers.get(edge.to)!.push(path(edge).at(-1)!);
    }
    const distance = (p: Point, a: Point, b: Point) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1];
      const t = Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)),
      );
      return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
    };
    const crossings = city.segments.flatMap((edge) =>
      city.stations
        .filter(
          (s) =>
            s.id !== edge.from &&
            s.id !== edge.to &&
            markers
              .get(s.id)!
              .some((p) =>
                path(edge).some((b, i, all) => i > 0 && distance(p, all[i - 1], b) < 12),
              ),
        )
        .map((s) => `${edge.id} @ ${s.names[0].value}`),
    );
    expect(crossings).toEqual([]);
  });

  it('places a single-line stop on its offset track without spanning a non-stopping line', () => {
    const city = structuredClone(example) as CityData;
    const edge = city.segments[0];
    const station = city.stations.find((s) => s.id === edge.from)!;
    city.segments = [
      {
        ...edge,
        points: [
          [station.x + 14, station.y],
          [station.x + 14, station.y + 100],
        ],
      },
    ];
    const span = stationSpans(city).get(station.id)!;
    expect(span.center).toEqual([station.x + 14, station.y]);
    expect(span.length).toBe(0);
    expect(span.padding).toBe(0);
  });

  it('spaces Jinshan stops evenly after the shared Xinzhuang approach', () => {
    const city = cities.find((c) => c.id === 'shanghai')!;
    const lengths = city.segments
      .filter((edge) => edge.lineId === 'shanghai-金山铁路')
      .slice(1)
      .map(({ points }) =>
        points!
          .slice(1)
          .reduce(
            (length, [x, y], i) => length + Math.hypot(x - points![i][0], y - points![i][1]),
            0,
          ),
      );
    expect(lengths).toHaveLength(7);
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(0.1);
  });

  it('keeps parallel Shanghai tracks distinct at shared stations', () => {
    const city = cities.find((c) => c.id === 'shanghai')!;
    const spans = stationSpans(city);
    const rail = city.segments.filter((s) => s.lineId === 'shanghai-金山铁路');
    const railStops = new Set(rail.flatMap((edge) => [edge.from, edge.to]));
    const interchanges = [...spans.keys()].filter((id) => railStops.has(id));
    expect(interchanges.sort()).toEqual(['310100025685025', '310100025685029']);
    expect(rail[0].points!.at(-1)).toEqual(rail[1].points![0]);
    for (const id of interchanges) expect(spans.get(id)!.length).toBeCloseTo(14, 1);
    const three = city.lines.find((line) => line.id === 'shanghai-3号线')!;
    const four = city.lines.find((line) => line.id === 'shanghai-4号线')!;
    const shared = three.stationIds.filter((id) => four.stationIds.includes(id));
    expect(shared).toHaveLength(10);
    for (const id of shared) {
      const span = spans.get(id)!;
      if (city.stations.find((s) => s.id === id)!.names[0].value === '曹杨路') {
        expect(span.from[1]).toBe(span.to[1]);
      } else expect(span.length).toBeCloseTo(10);
    }
  });

  it('keeps Jinshan clear of the intermediate Line 1 station markers even when highlighted', () => {
    const city = cities.find((c) => c.id === 'shanghai')!;
    const points = city.segments.find(
      (s) => s.lineId === 'shanghai-金山铁路' && s.to === '310100025685029',
    )!.points!;
    for (const id of ['310100025685028', '310100025685027', '310100025685026']) {
      const station = city.stations.find((s) => s.id === id)!;
      const clearance = Math.min(
        ...points.slice(1).map((b, i) => {
          const a = points[i],
            dx = b[0] - a[0],
            dy = b[1] - a[1];
          const t = Math.max(
            0,
            Math.min(1, ((station.x - a[0]) * dx + (station.y - a[1]) * dy) / (dx * dx + dy * dy)),
          );
          return Math.hypot(station.x - a[0] - t * dx, station.y - a[1] - t * dy);
        }),
      );
      // Ordinary marker radius + outline + the widest route stroke's half-width.
      expect(clearance).toBeGreaterThan(5.7 + 0.9 + 9 / 2);
    }
  });

  it('keeps the same track spacing along parallel sections in Hangzhou', () => {
    const city = cities.find((c) => c.id === 'hangzhou')!;
    const spans = stationSpans(city);
    const stations = new Map(city.stations.map((s) => [s.names[0].value, s]));
    const gap = (name: string) => spans.get(stations.get(name)!.id)!.length;
    const spacing = gap('武林广场');
    expect(spacing).toBeGreaterThan(12);
    for (const name of ['西湖文化广场', '火车东站', '彭埠', '萧山国际机场', '永盛路']) {
      expect(gap(name), name).toBeCloseTo(spacing, 2);
    }
  });

  it('aligns Guangzhou stations across lines', () => {
    const city = cities.find((c) => c.id === 'guangzhou')!;
    const stations = new Map(city.stations.map((s) => [s.names[0].value, s]));
    for (const row of [
      ['浔峰岗北', '上步', '乐嘉路'],
      ['梓元岗', '越秀公园'],
      ['广州东站', '龙口西', '五山', '天河智慧城', '科丰路'],
      ['体育中心', '岗顶', '华景路', '大观南路', '加庄'],
      ['冼村', '天河公园'],
      ['天河珠村', '姬堂'],
    ]) {
      const heights = row.map((name) => stations.get(name)!.y);
      expect(new Set(heights).size, row.join(' / ')).toBe(1);
    }
  });

  it('uses the same perpendicular track gap at Guangzhou South and in University Town', () => {
    const city = cities.find((c) => c.id === 'guangzhou')!;
    const spans = stationSpans(city);
    const gap = (name: string) => {
      const station = city.stations.find((s) => s.names[0].value === name)!;
      const span = spans.get(station.id)!;
      expect(span.padding).toBeLessThan(0.01);
      return span.length;
    };
    const spacing = gap('广州南站');
    expect(spacing).toBeGreaterThan(12);
    for (const name of ['石壁', '官洲', '大学城北', '大学城南']) {
      expect(gap(name), name).toBeCloseTo(spacing, 2);
    }
    expect(spans.has(city.stations.find((s) => s.names[0].value === '北滘公园')!.id)).toBe(false);
  });

  it('keeps Guangzhou 4/12 parallel through Daxuechengbei', () => {
    const city = cities.find((c) => c.id === 'guangzhou')!;
    const station = city.stations.find((s) => s.names.some((n) => n.value === '大学城北'))!.id;
    const ports = ['4号线', '12号线'].map((line) => {
      const points = city.segments
        .filter((e) => e.lineId === `guangzhou-${line}` && [e.from, e.to].includes(station))
        .map((e) => (e.from === station ? e.points![0] : e.points!.at(-1)!));
      expect(points).toHaveLength(2);
      expect(points[0]).toEqual(points[1]);
      return points[0];
    });
    expect(ports[0]).not.toEqual(ports[1]);
  });

  it('draws multi-line stops as ordinary stops only when every line shares a drawn section', () => {
    const merged = (cityId: string, name: string) => {
      const city = cities.find((c) => c.id === cityId)!;
      const station = city.stations.find((s) => s.names.some((n) => n.value === name))!;
      return mergedStops(city).has(station.id);
    };
    expect(merged('shanghai', '中潭路')).toBe(true);
    expect(merged('shanghai', '人民广场')).toBe(false);
    expect(merged('valencia', 'Campanar')).toBe(true);
    expect(merged('valencia', 'Empalme')).toBe(false);
    // Two lines sharing a neighbour on separately drawn tracks still meet at an interchange.
    expect(merged('paris', 'Hôtel de Ville')).toBe(false);
    // Offset tracks wider than a shared section keep the capsule and the interchange marker.
    expect(merged('malaga', 'El Perchel')).toBe(false);
    expect(merged('london', 'Great Portland Street')).toBe(true);
    expect(merged('london', 'Kew Gardens')).toBe(false);
  });
});

describe.each(['paris', 'guangzhou', 'harbin', 'london'])('%s track geometry', (id) => {
  const city = cities.find((c) => c.id === id)!;
  it('rounds bends between straight horizontal, vertical or 45-degree runs', () => {
    for (const edge of city.segments) {
      const points = edge.points!;
      let previous: number | undefined;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        const dx = b[0] - a[0],
          dy = b[1] - a[1];
        const angle = Math.atan2(dy, dx);
        // Older quarter circles use four chords. Allow for rounding their coordinates.
        if (previous !== undefined)
          expect(Math.cos(angle - previous), edge.id).toBeGreaterThan(
            Math.cos((25 * Math.PI) / 180),
          );
        previous = angle;
        if (Math.hypot(dx, dy) <= 25) continue;
        const degrees = (angle * 180) / Math.PI;
        expect(Math.abs(degrees - Math.round(degrees / 45) * 45), edge.id).toBeLessThan(1);
      }
    }
  });
});

describe.each(['paris', 'guangzhou', 'harbin', 'london', 'hangzhou'])(
  '%s station geometry',
  (id) => {
    it('continues straight through each non-branching stop on the same line', () => {
      const city = cities.find((c) => c.id === id)!;
      const approaches = new Map<string, number[]>();
      for (const edge of city.segments) {
        const p = edge.points!;
        for (const [station, a, b] of [
          [edge.from, p[0], p[1]],
          [edge.to, p.at(-1)!, p.at(-2)!],
        ] as const) {
          const key = edge.lineId + '/' + station;
          const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
          approaches.set(key, [...(approaches.get(key) ?? []), angle]);
        }
      }
      for (const [key, angles] of approaches) {
        if (angles.length !== 2) continue;
        expect(Math.cos(angles[0] - angles[1]), key).toBeLessThan(-Math.cos(Math.PI / 180));
      }
    });
  },
);
