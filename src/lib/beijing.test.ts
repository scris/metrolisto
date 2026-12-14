import { describe, expect, it } from 'vitest';
import { cities } from '../data';
import { stationSpans } from './mapGeometry';

const city = cities.find((c) => c.id === 'beijing')!;
const station = (name: string) => city.stations.find((s) => s.names[0].value === name)!;

describe('Beijing map geometry', () => {
  it('aligns station rows on the north and east sides of the inner ring', () => {
    for (const row of [
      ['万泉河桥', '北京大学东门'],
      [
        '蓝靛厂',
        '车道沟',
        '万寿寺',
        '魏公村',
        '安德里北街',
        '和平里北街',
        '柳芳',
        '亮马桥',
        '将台',
        '东坝',
      ],
      ['东风北桥', '东坝南'],
      ['左家庄', '农业展览馆', '枣营', '姚家园'],
    ]) {
      expect(new Set(row.map((name) => station(name).y)).size).toBe(1);
    }
    expect(station('回龙观西大街').x).toBe(station('育知路').x);
    expect(station('车公庄西').x).toBe(station('南礼士路').x);
  });

  it('spaces Tiantongyuan stops evenly and keeps Beiyuan east of the Line 17 crossing', () => {
    const [west, middle, east] = ['天通苑', '太平庄', '天通苑东'].map(station);
    expect(middle.x - west.x).toBe(east.x - middle.x);
    expect(middle.x - west.x).toBeGreaterThanOrEqual(60);
    const beiyuan = station('北苑');
    const path = city.segments.find(
      (e) => e.from === station('清河营').id && e.to === east.id,
    )!.points!;
    const [x, y] = path[0];
    expect(path[1][0]).toBe(x);
    expect(beiyuan.y).toBeLessThan(y);
    expect(beiyuan.y).toBeGreaterThan(path[1][1]);
    expect(beiyuan.x).toBeGreaterThan(x);
    expect(beiyuan.x).toBeLessThan(station('望京西').x);
  });

  it('spaces Line 8 evenly along the bends between Olympic Park and Huoying', () => {
    const stops = [
      '奥林匹克公园',
      '森林公园南门',
      '林萃桥',
      '永泰庄',
      '西小口',
      '育新',
      '霍营',
    ].map(station);
    const lengths = stops.slice(1).map((stop, i) => {
      const points = city.segments.find(
        (e) => e.lineId === 'beijing-8号线' && e.from === stops[i].id && e.to === stop.id,
      )!.points!;
      return points
        .slice(1)
        .reduce((sum, [x, y], j) => sum + Math.hypot(x - points[j][0], y - points[j][1]), 0);
    });
    expect(Math.max(...lengths) - Math.min(...lengths)).toBeLessThan(0.1);
  });

  it('aligns the northern stations and brings Line 13 straight into Dongzhimen', () => {
    for (const [a, b] of [
      ['立水桥南', '清河营'],
      ['北苑路北', '红军营'],
      ['东直门', '西直门'],
    ]) {
      expect(station(a).y).toBe(station(b).y);
    }
    const east = ['望京西', '芍药居', '光熙门', '柳芳', '东直门'].map(station);
    for (const [i, next] of east.slice(1).entries()) {
      const edge = city.segments.find(
        (e) => e.lineId === 'beijing-13号线' && e.from === east[i].id && e.to === next.id,
      );
      expect(edge?.points).toEqual([
        [east[0].x, east[i].y],
        [east[0].x, next.y],
      ]);
    }
  });

  it('aligns the eastern corridors and keeps Line 16 straight through Fengtai', () => {
    for (const column of [
      ['石佛营', '十里堡', '四惠'],
      ['朝阳站', '青年路', '四惠东'],
      ['褡裢坡', '高碑店'],
      ['黄渠', '传媒大学'],
    ]) {
      expect(new Set(column.map((name) => station(name).x)).size).toBe(1);
    }
    expect(station('丰台站').y).toBe(station('东管头南').y);
    expect(station('丰台站').y).toBe(station('丰台南路').y);
    expect(station('丰台站').x).toBe(station('泥洼').x);
  });

  it('keeps through tracks straight at stops and rounds turns between them', () => {
    const approaches = new Map<string, { point: number[]; angle: number }>();
    for (const edge of city.segments) {
      // The airport shuttle reverses at the terminals on a directed cubic loop.
      if (edge.curve === 'cubic') continue;
      const points = edge.points!;
      const angles = points.slice(1).map(([x, y], i) => {
        const dx = x - points[i][0],
          dy = y - points[i][1];
        const angle = Math.atan2(dy, dx);
        if (i === 0 || i === points.length - 2) {
          expect(Math.hypot(dx, dy), edge.id).toBeGreaterThanOrEqual(8);
          expect(Math.sin(4 * angle), edge.id).toBeCloseTo(0, 6);
        }
        return angle;
      });
      for (let i = 1; i < angles.length; i++) {
        expect(Math.cos(angles[i] - angles[i - 1]), edge.id).toBeGreaterThan(
          Math.cos(Math.PI / 20),
        );
      }
      for (const [id, point, angle] of [
        [edge.from, points[0], angles[0]],
        [edge.to, points.at(-1)!, angles.at(-1)! + Math.PI],
      ] as const) {
        const key = edge.lineId + ':' + id;
        const other = approaches.get(key);
        if (other) {
          expect(point, key).toEqual(other.point);
          expect(Math.cos(other.angle - angle), key).toBeCloseTo(-1, 6);
        }
        approaches.set(key, { point, angle });
      }
    }
  });

  it.each([
    ['金安桥', '苹果园'],
    ['西二旗', '清河站'],
    ['花庄', '环球度假区'],
  ])('keeps two parallel tracks from %s to %s', (from, to) => {
    const a = station(from),
      b = station(to);
    const spans = stationSpans(city);
    const paths = city.segments
      .filter((e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id))
      .map((e) => (e.from === a.id ? e.points! : [...e.points!].reverse()));
    expect(paths).toHaveLength(2);
    for (const path of paths) expect(path).toHaveLength(2);
    for (const [i, s] of [a, b].entries()) {
      expect(spans.get(s.id)?.length).toBe(14);
      expect(spans.get(s.id)?.center).toEqual([s.x, s.y]);
      const [dx, dy] = paths[1][i].map((v, j) => v - paths[0][i][j]);
      expect(Math.hypot(dx, dy)).toBe(14);
      expect(dx * (b.x - a.x) + dy * (b.y - a.y)).toBe(0);
    }
  });
});
