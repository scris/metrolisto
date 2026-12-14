import { describe, expect, it } from 'vitest';
import { cities } from '../data';
import { contributionLabel, localisedName } from './i18n';
import { createNetwork, findRoute, isInterchange, searchStations } from './network';

const city = cities.find((c) => c.id === 'harbin')!;
const network = createNetwork(city);
const id = (name: string) => city.stations.find((s) => s.names[0].value === name)!.id;
const trip = (from: string, to: string) => findRoute(network, id(from), id(to), [], 'transfers')!;

describe('Harbin Metro', () => {
  it('credits scris and counts Jingpo Road just once', () => {
    expect(contributionLabel(city, 'zh-CN')).toBe('由 scris 贡献');
    expect(city.lines.map((l) => l.stationIds.length)).toEqual([23, 19, 36]);
    expect(city.stations).toHaveLength(73);
    expect(city.segments).toHaveLength(76);
    expect(city.segments.every((e) => e.from !== e.to)).toBe(true);
    expect(trip('渤海路', '瓦盆窑').stationIds).toEqual(['渤海路', '镜泊路', '瓦盆窑'].map(id));
  });

  it('connects all five interchanges and closes Line 3 in both directions', () => {
    expect(
      city.stations
        .filter((s) => isInterchange(network, s.id))
        .map((s) => s.names[0].value)
        .sort(),
    ).toEqual(['医大二院', '太平桥', '人民广场', '珠江路', '博物馆'].sort());
    const loop = city.lines[2].stationIds;
    for (const [i, a] of loop.entries()) {
      const b = loop[(i + 1) % loop.length];
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        expect(findRoute(network, from, to)?.stationIds).toEqual([from, to]);
      }
    }
    expect(trip('哈尔滨东站', '哈尔滨站').transferIds).toEqual([id('博物馆')]);
    expect(trip('太阳岛', '群力第五大道').transferIds).toEqual([id('人民广场')]);
  });

  it('finds stations by Chinese names, English names and Pinyin', () => {
    for (const s of city.stations) expect(s.names.map((n) => n.language)).toEqual(['zh-CN', 'en']);
    for (const query of ['哈西站', 'Harbin West Railway Station', 'haerbinxizhan']) {
      expect(localisedName(searchStations(network, query)[0], 'zh-CN')).toBe('哈尔滨西站');
    }
  });
});
