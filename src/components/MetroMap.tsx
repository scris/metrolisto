import { useLocale } from './LocaleProvider';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Focus,
  LocateFixed,
  Maximize2,
  Minus,
  PanelBottomClose,
  PanelBottomOpen,
  Plus,
  RotateCcw,
  X,
} from 'lucide-react';
import { lineStyle } from '../lib/lineStyle';
import { isInterchange, type Network } from '../lib/network';
import {
  cubicArrow,
  cubicPath,
  mergedStops,
  stationMarkerDistance,
  stationSpans,
  type StationSpan,
} from '../lib/mapGeometry';
import { labelLineOverlap } from '../lib/mapLabels';
import { lightingDensity, lightingRadius } from '../lib/mapDensity';
import type { Progress, Route, Station } from '../types';
import { mapRivers } from '../data/rivers';

interface Props {
  network: Network;
  progress: Progress;
  route: Route | null;
  activeLine: string | null;
  exploredOnly: boolean;
  focusStation: Station | null;
  onDismissStation?: () => void;
  onStation: (station: Station) => void;
  manualStationIds: Set<string>;
  onUnlightStation: (station: Station) => void;
  onSetEndpoint: (id: string, kind: 'from' | 'to') => void;
  bottomDockOpen?: boolean;
  onToggleBottomDock?: () => void;
}

const COLOR = {
  visited: '#155be7',
  transferred: '#e37318',
  passed: '#7aa0f2',
  idle: '#b4bac4',
  dim: '#d5dbe4',
  halo: '#f9fbfd',
};

function blend(from: string, to: string, amount: number) {
  if (!amount) return from;
  if (amount === 1) return to;
  const channels = [1, 3, 5].map((i) => {
    const a = parseInt(from.slice(i, i + 2), 16);
    const b = parseInt(to.slice(i, i + 2), 16);
    return Math.round(a + (b - a) * amount);
  });
  return `rgb(${channels.join(',')})`;
}

function StationMarker({
  station,
  span,
  r,
  ...paint
}: {
  station: Station;
  span?: StationSpan;
  r: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
  opacity?: number;
}) {
  if (!span || !span.length)
    return (
      <circle
        cx={span?.center[0] ?? station.x}
        cy={span?.center[1] ?? station.y}
        r={r}
        {...paint}
      />
    );
  // A station is always a circle or one straight capsule, never a branched glyph.
  const path = `M ${span.from.join(' ')} L ${span.to.join(' ')}`;
  const radius = r + span.padding;
  return (
    <g opacity={paint.opacity}>
      {paint.stroke && (
        <path
          d={path}
          fill="none"
          stroke={paint.stroke}
          strokeWidth={radius * 2 + (paint.strokeWidth ?? 0)}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      <path
        d={path}
        fill="none"
        stroke={paint.fill}
        strokeWidth={radius * 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
  );
}

export default function MetroMap({
  network,
  progress,
  route,
  activeLine,
  exploredOnly,
  focusStation,
  onStation,
  onDismissStation,
  manualStationIds,
  onUnlightStation,
  onSetEndpoint,
  bottomDockOpen,
  onToggleBottomDock,
}: Props) {
  const { locale, t, name } = useLocale();
  const { city } = network;
  const river = mapRivers[city.id];
  const spans = useMemo(() => stationSpans(city), [city]);
  const lineOverlap = useMemo(() => labelLineOverlap(city), [city]);
  // Stops that only offer a change between direct services, or whose lines all run together on
  // a shared section, keep the ordinary marker.
  const interchanges = useMemo(() => {
    const merged = mergedStops(city);
    return new Set(
      city.stations
        .filter((s) => isInterchange(network, s.id) && !merged.has(s.id))
        .map((s) => s.id),
    );
  }, [network, city]);
  const frame = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 900, height: 570 });
  const mobile = !!onToggleBottomDock;
  const home = useMemo(() => {
    const [x, y] = city.center;
    // Match the scale to the density of stations in the centre, not to distant branches.
    const radii = city.stations.map((s) => Math.hypot(s.x - x, s.y - y)).sort((a, b) => a - b);
    const density = Math.max(0.72, Math.min(1.7, Math.sqrt((radii[30] ?? 500) / 320)));
    const width = density * Math.max(720, size.width * 1.56, size.height * 1.1);
    return { x, y, width };
  }, [city, size]);
  const [view, setView] = useState({ x: city.center[0], y: city.center[1], width: 2050 });
  const centered = useRef(true);
  const beforeFilter = useRef<{ view: typeof view; centered: boolean } | null>(null);
  const [selected, setSelected] = useState<Station | null>(null);
  const dismissStation = () => {
    setSelected(null);
    onDismissStation?.();
  };
  const [labelsOn, setLabelsOn] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const maxWidth = useMemo(() => {
    const xs = city.stations.map((s) => s.x);
    const ys = city.stations.map((s) => s.y);
    return Math.max(
      6000,
      2 * (Math.max(...xs) - Math.min(...xs)),
      (2 * (Math.max(...ys) - Math.min(...ys)) * size.width) / size.height,
    );
  }, [city, size]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const gestureStart = useRef({ x: 0, y: 0 });
  const height = (view.width * size.height) / size.width;
  const routeEdges = useMemo(() => new Set(route?.segmentIds), [route]);
  const routeStations = useMemo(() => new Set(route?.stationIds), [route]);
  const scale = view.width / size.width;
  const radii = useMemo(
    () => lightingRadius(city.stations, progress.litStations),
    [city, progress.litStations],
  );
  const density = useMemo(() => {
    const values = new Map<string, number>();
    if (!route && !activeLine) {
      for (const [id, radius] of radii) {
        values.set(id, lightingDensity(radius, scale) * (exploredOnly ? 0.55 : 1));
      }
    }
    return values;
  }, [radii, scale, route, activeLine, exploredOnly]);

  useEffect(() => {
    if (mobile) setExpanded(false);
  }, [mobile]);
  useEffect(() => {
    if (centered.current) setView(home);
  }, [home]);

  useEffect(() => {
    const observer = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      if (width && height) setSize({ width, height });
    });
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);

  const fit = (ids?: string[], segmentIds?: string[]) => {
    const stations = ids ? ids.map((id) => network.stationById.get(id)!) : city.stations;
    if (!stations.length) return;
    const stationIds = new Set(stations.map((s) => s.id));
    const points = city.segments
      .filter((s) =>
        segmentIds ? segmentIds.includes(s.id) : stationIds.has(s.from) && stationIds.has(s.to),
      )
      .flatMap((s) => s.points ?? []);
    const xs = [...stations.map((s) => s.x), ...points.map((p) => p[0])],
      ys = [...stations.map((s) => s.y), ...points.map((p) => p[1])];
    const minX = Math.min(...xs),
      maxX = Math.max(...xs),
      minY = Math.min(...ys),
      maxY = Math.max(...ys);
    // Reserve screen space for the floating toolbar and controls, even on very large networks.
    const top = expanded ? 30 : (mobile ? 132 : 165) + (activeLine || route ? 46 : 0);
    const bottom = expanded ? 30 : mobile ? 174 : 80;
    const usableHeight = Math.max(size.height * 0.36, size.height - top - bottom);
    const usableWidth = Math.max(size.width * 0.68, size.width - 140);
    const width = Math.max(
      540,
      ((maxX - minX + 40) * size.width) / usableWidth,
      ((maxY - minY + 40) * size.width) / usableHeight,
    );
    centered.current = false;
    setView({
      x: (minX + maxX) / 2,
      y: (minY + maxY) / 2 - ((top - bottom) * width) / size.width / 2,
      width,
    });
  };

  useEffect(() => {
    if (focusStation) {
      setSelected(focusStation);
      centered.current = false;
      setView({
        x: focusStation.x,
        y: focusStation.y + (mobile ? 95 : 0),
        width: mobile ? 560 : 1020,
      });
    }
  }, [focusStation, network]);

  useEffect(() => {
    if (route) {
      setSelected(null);
      fit(route.stationIds, route.segmentIds);
    }
  }, [route, size.width, size.height]); // keep the full route visible after layout changes
  useEffect(() => {
    if (activeLine) {
      beforeFilter.current ??= { view, centered: centered.current };
      setSelected(null);
      fit(network.lineById.get(activeLine)?.stationIds);
    } else if (beforeFilter.current) {
      if (!focusStation && !route) {
        centered.current = beforeFilter.current.centered;
        setView(centered.current ? home : beforeFilter.current.view);
      }
      beforeFilter.current = null;
    }
  }, [activeLine, size.width, size.height]);

  useEffect(() => {
    const el = frame.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest('.station-popover')) return;
      e.preventDefault();
      centered.current = false;
      const rect = el.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5,
        py = (e.clientY - rect.top) / rect.height - 0.5;
      setView((v) => {
        const width = Math.min(maxWidth, Math.max(360, v.width * Math.exp(e.deltaY * 0.0015)));
        return {
          width,
          x: v.x + px * (v.width - width),
          y: v.y + (py * (v.width - width) * rect.height) / rect.width,
        };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [maxWidth]);

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
        setSelected(null);
        onDismissStation?.();
      }
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, [onDismissStation]);

  // Measure controls on layout changes only. During pan/zoom their screen bounds
  // can be projected into map coordinates without reading layout on each frame.
  const [obstacles, setObstacles] = useState<DOMRect[]>([]);
  useEffect(() => {
    const el = frame.current;
    const app = el?.closest('.map-page');
    if (!el || !app) return;
    const controls = expanded
      ? el.querySelectorAll('.map-ctl')
      : app.querySelectorAll(
          '.topbar > *, .map-toolbar > *, .map-ctl, .mobile-progress, .mobile-dock, .active-line, .map-workspace > .map-foot',
        );
    const observer = new ResizeObserver(() => {
      const origin = el.getBoundingClientRect();
      setObstacles(
        Array.from(controls, (c) => {
          const rect = c.getBoundingClientRect();
          return new DOMRect(
            rect.left - origin.left,
            rect.top - origin.top,
            rect.width,
            rect.height,
          );
        }).filter((r) => r.width > 0),
      );
    });
    controls.forEach((control) => observer.observe(control));
    return () => observer.disconnect();
  }, [size, mobile, expanded, activeLine, route, locale, selected, bottomDockOpen]);

  const stationNames = useMemo(
    () => new Map(city.stations.map((s) => [s.id, name(s)])),
    [city, name],
  );
  const labels = useMemo(() => {
    if (!labelsOn) return [];
    const boxes = obstacles.map((r) => ({
      x: view.x - view.width / 2 + r.left * scale,
      y: view.y - height / 2 + r.top * scale,
      w: r.width * scale,
      h: r.height * scale,
    }));
    return [...city.stations]
      .filter(
        (s) =>
          s.x > view.x - view.width / 2 - 50 &&
          s.x < view.x + view.width / 2 + 50 &&
          s.y > view.y - height / 2 - 50 &&
          s.y < view.y + height / 2 + 50,
      )
      .sort((a, b) => {
        const priority = (s: Station) =>
          (s.id === selected?.id ? 20 : 0) +
          (routeStations.has(s.id) ? 10 : 0) +
          (interchanges.has(s.id) ? 5 : 0) +
          (progress.stations.has(s.id) ? 3 : 0);
        return priority(b) - priority(a);
      })
      .flatMap((s) => {
        if (activeLine && !network.lineById.get(activeLine)!.stationIds.includes(s.id)) return [];
        const quiet = s.id === selected?.id ? 0 : (density.get(s.id) ?? 0);
        const fontSize = Math.max(16 - quiet * 1.5, scale * 12);
        const spacingX = 8 + quiet * scale * 9;
        const spacingY = 5 + quiet * scale * 6;
        const w =
            Array.from(stationNames.get(s.id)!).reduce(
              (width, char) => width + (/[^\x00-\x7F]/.test(char) ? 1 : 0.62),
              0,
            ) * fontSize,
          h = fontSize * 1.3,
          gap = Math.max(14, scale * 7) + (spans.get(s.id)?.padding ?? 0);
        const span = spans.get(s.id),
          [cx, cy] = span?.center ?? [s.x, s.y],
          minX = span ? Math.min(span.from[0], span.to[0]) : s.x,
          maxX = span ? Math.max(span.from[0], span.to[0]) : s.x,
          minY = span ? Math.min(span.from[1], span.to[1]) : s.y,
          maxY = span ? Math.max(span.from[1], span.to[1]) : s.y;
        const directions = [
          { x: maxX + gap, y: cy - h / 2 },
          { x: minX - w - gap, y: cy - h / 2 },
          { x: cx - w / 2, y: minY - h - gap },
          { x: cx - w / 2, y: maxY + gap },
        ];
        if ((s.label ?? 0) % 2) directions.reverse();
        // At crossings, all four sides can be occupied by tracks; try the corners too.
        directions.push(
          { x: maxX + gap, y: minY - h - gap },
          { x: minX - w - gap, y: minY - h - gap },
          { x: maxX + gap, y: maxY + gap },
          { x: minX - w - gap, y: maxY + gap },
        );
        const candidates = directions.filter(
          (p) =>
            p.x >= view.x - view.width / 2 + scale * 8 &&
            p.x + w <= view.x + view.width / 2 - scale * 8 &&
            p.y >= view.y - height / 2 + scale * 8 &&
            p.y + h <= view.y + height / 2 - scale * 8 &&
            !boxes.some(
              (b) =>
                p.x < b.x + b.w + spacingX &&
                p.x + w + spacingX > b.x &&
                p.y < b.y + b.h + spacingY &&
                p.y + h + spacingY > b.y,
            ),
        );
        // Keep interchange names, but avoid painting ordinary names across busy tracks.
        let box;
        let best = Infinity;
        for (const position of candidates) {
          const overlap = lineOverlap({ ...position, w, h });
          if (overlap < best) {
            best = overlap;
            box = position;
          }
          if (!overlap) break;
        }
        if (!box || (quiet > 0.5 && !interchanges.has(s.id) && best > fontSize)) return [];
        boxes.push({ ...box, w, h });
        return [{ station: s, x: box.x, y: box.y + h * 0.77, fontSize, quiet }];
      });
  }, [
    view,
    size,
    city,
    labelsOn,
    stationNames,
    density,
    obstacles,
    selected,
    activeLine,
    progress,
    routeStations,
    network,
    spans,
    lineOverlap,
    interchanges,
    height,
    scale,
    locale,
    name,
  ]);

  const zoom = (factor: number) => {
    centered.current = false;
    setView((v) => ({ ...v, width: Math.max(360, Math.min(maxWidth, v.width * factor)) }));
  };
  const canSelect = (s: Station) =>
    (!activeLine || network.lineById.get(activeLine)!.stationIds.includes(s.id)) &&
    (!route || routeStations.has(s.id));
  const selectStation = (s: Station) => {
    if (canSelect(s) && !moved.current) {
      setSelected(s);
      onStation(s);
    }
  };
  const selectedState = selected ? progress.stations.get(selected.id) : undefined;
  const selectedLit = !!selected && progress.litStations.has(selected.id);

  const hasPopover = !!selected && canSelect(selected);

  // Adjacent sections must meet at the same width regardless of visit history.
  const trackWidth = Math.max(5.4, scale * 2.2);
  // Panning changes the viewBox and visible names, not the underlying geometry.
  const networkLayer = useMemo(
    () => (
      <>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          {city.segments.map((edge) => {
            const line = network.lineById.get(edge.lineId)!;
            const a = network.stationById.get(edge.from)!,
              b = network.stationById.get(edge.to)!;
            const isLit = progress.segments.has(edge.id),
              isRoute = routeEdges.has(edge.id);
            const dim = (activeLine && activeLine !== edge.lineId) || (route && !isRoute);
            const points = edge.points ?? [
              [a.x, a.y],
              [b.x, b.y],
            ];
            const showHistory = !route && progress.segments.size > 0;
            let color = line.color;
            if (!isLit && !isRoute) {
              if (exploredOnly && !activeLine) color = COLOR.dim;
              else if (!exploredOnly && showHistory) color = blend(line.color, COLOR.halo, 0.62);
            }
            const strokeWidth = isRoute ? Math.max(9, trackWidth) : trackWidth;
            // Place a direction arrow on the longest straight leg, clear of station markers.
            const arrow = edge.oneWay
              ? edge.curve === 'cubic'
                ? cubicArrow(points)
                : points
                    .slice(1)
                    .map((p, i) => ({
                      x: (p[0] + points[i][0]) / 2,
                      y: (p[1] + points[i][1]) / 2,
                      angle: (Math.atan2(p[1] - points[i][1], p[0] - points[i][0]) * 180) / Math.PI,
                      length: Math.hypot(p[0] - points[i][0], p[1] - points[i][1]),
                    }))
                    .sort((a, b) => b.length - a.length)[0]
              : null;
            const arrowSize = Math.max(9, scale * 5);
            return (
              <g
                key={edge.id}
                opacity={
                  dim ? 0.11 : isRoute || activeLine || exploredOnly || showHistory ? 1 : 0.89
                }
              >
                {edge.curve === 'cubic' ? (
                  <path
                    d={cubicPath(points)}
                    stroke={color}
                    strokeWidth={strokeWidth}
                    className={isRoute ? 'preview-line' : ''}
                  />
                ) : (
                  <polyline
                    points={points.map((p) => p.join(',')).join(' ')}
                    stroke={color}
                    strokeWidth={strokeWidth}
                    className={isRoute ? 'preview-line' : ''}
                  />
                )}
                {arrow && arrow.length > arrowSize * 4 && (
                  <path
                    d={`M ${-arrowSize} ${-arrowSize * 0.65} L ${arrowSize} 0 L ${-arrowSize} ${arrowSize * 0.65} Z`}
                    transform={`translate(${arrow.x} ${arrow.y}) rotate(${arrow.angle})`}
                    fill={color}
                    stroke={COLOR.halo}
                    strokeWidth={Math.max(1.5, scale)}
                  >
                    <title>{`${name(a)} → ${name(b)} ${t('· 单向运行')}`}</title>
                  </path>
                )}
              </g>
            );
          })}
        </g>
        <g>
          {city.stations.map((s) => {
            const span = spans.get(s.id),
              [cx, cy] = span?.center ?? [s.x, s.y];
            const state = progress.stations.get(s.id),
              interchange = interchanges.has(s.id);
            const inRoute = routeStations.has(s.id),
              inLine = !activeLine || network.lineById.get(activeLine)!.stationIds.includes(s.id);
            const quiet = s.id === selected?.id ? 0 : (density.get(s.id) ?? 0);
            const radius = Math.max(
              interchange ? 9 : 5.8,
              Math.min(scale, 5) * (interchange ? 4.5 : 3),
            );
            const markerScale = 1 - 0.28 * quiet;
            const r = radius * markerScale;
            const idleColor =
              !exploredOnly || activeLine
                ? interchange
                  ? '#374359'
                  : network.stationLines.get(s.id)?.[0]?.color
                : COLOR.idle;
            const color = state?.visited
              ? COLOR.visited
              : state?.transferred
                ? COLOR.transferred
                : state?.passed
                  ? COLOR.passed
                  : (idleColor ?? COLOR.idle);
            const opacity = !inLine || (route && !inRoute) ? 0.2 : 1;
            return (
              <g
                key={s.id}
                role="button"
                tabIndex={canSelect(s) ? 0 : -1}
                aria-disabled={!canSelect(s)}
                aria-label={t('点亮站点 {0}', name(s))}
                onClick={(e) => {
                  // Assistive technologies can dispatch a click without pointer events.
                  if (e.detail === 0) {
                    moved.current = false;
                    selectStation(s);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    moved.current = false;
                    selectStation(s);
                  }
                }}
                className="map-station"
                opacity={opacity}
              >
                <title>
                  {`${stationNames.get(s.id)} · ${network.stationLines.get(s.id)!.map(name).join(' / ')}${
                    state?.visited
                      ? t(' · 已上下车')
                      : state?.transferred
                        ? t(' · 已换乘')
                        : state?.passed
                          ? t(' · 已途经')
                          : ''
                  }`}
                </title>
                <StationMarker
                  station={s}
                  span={span}
                  r={Math.max(radius + 7, scale * 9)}
                  fill="transparent"
                />
                {selected?.id === s.id && (
                  <StationMarker
                    station={s}
                    span={span}
                    r={24}
                    fill={COLOR.visited}
                    opacity={0.12}
                  />
                )}
                <StationMarker
                  station={s}
                  span={span}
                  r={r}
                  fill={state?.visited ? COLOR.visited : state?.transferred ? '#fff1e9' : 'white'}
                  stroke={
                    inRoute
                      ? COLOR.visited
                      : state?.visited
                        ? blend(COLOR.visited, '#ffffff', quiet)
                        : color
                  }
                  strokeWidth={Math.max(interchange ? 2.6 : 2.1, Math.min(scale, 4) * 1.4)}
                />
                {interchange && (
                  <circle cx={cx} cy={cy} r={r * 0.34} fill={state?.visited ? 'white' : color} />
                )}
                {state?.visited && state.transferred && (
                  <circle
                    cx={cx + 6 * markerScale}
                    cy={cy - 6 * markerScale}
                    r={3.4 - 0.6 * quiet}
                    fill={COLOR.transferred}
                    stroke="white"
                    strokeWidth="1"
                  />
                )}
              </g>
            );
          })}
        </g>
      </>
    ),
    [
      city,
      network,
      name,
      stationNames,
      t,
      scale,
      trackWidth,
      density,
      progress,
      activeLine,
      exploredOnly,
      route,
      routeEdges,
      routeStations,
      interchanges,
      spans,
      selected,
      onStation,
    ],
  );

  return (
    <div
      ref={frame}
      className={`map-frame ${expanded ? 'expanded' : ''} ${hasPopover ? 'has-popover' : ''}`.trim()}
    >
      <svg
        className="network-svg"
        viewBox={`${view.x - view.width / 2} ${view.y - height / 2} ${view.width} ${height}`}
        role="group"
        aria-label={t('{0}地铁示意图，可拖动和缩放，点击站点单独点亮', name(city))}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          const delta = view.width * 0.1;
          if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-'].includes(e.key))
            e.preventDefault();
          if (e.key === '+') zoom(0.8);
          if (e.key === '-') zoom(1.25);
          if (e.key.startsWith('Arrow')) centered.current = false;
          if (e.key.startsWith('Arrow'))
            setView((v) => ({
              ...v,
              x: v.x + (e.key === 'ArrowLeft' ? -delta : e.key === 'ArrowRight' ? delta : 0),
              y: v.y + (e.key === 'ArrowUp' ? -delta : e.key === 'ArrowDown' ? delta : 0),
            }));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (!pointers.current.size) {
            moved.current = false;
            gestureStart.current = { x: e.clientX, y: e.clientY };
          }
          if (pointers.current.size) moved.current = true;
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const old = pointers.current.get(e.pointerId);
          if (!old) return;
          const dx = e.clientX - old.x,
            dy = e.clientY - old.y;
          if (
            Math.hypot(e.clientX - gestureStart.current.x, e.clientY - gestureStart.current.y) > 5
          )
            moved.current = true;
          if (moved.current) centered.current = false;
          if (pointers.current.size === 2) {
            const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)![1];
            const before = Math.hypot(old.x - other.x, old.y - other.y),
              after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
            if (before > 0 && after > 0) {
              const rect = e.currentTarget.getBoundingClientRect();
              const px = (other.x - rect.left) / rect.width - 0.5;
              const py = (other.y - rect.top - rect.height / 2) / rect.width;
              centered.current = false;
              setView((v) => {
                const width = Math.max(360, Math.min(maxWidth, (v.width * before) / after));
                return { width, x: v.x + px * (v.width - width), y: v.y + py * (v.width - width) };
              });
            }
            moved.current = true;
          } else if (moved.current)
            setView((v) => ({
              ...v,
              x: v.x - (dx * v.width) / size.width,
              y: v.y - (dy * v.width) / size.width,
            }));
          pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        }}
        onPointerUp={(e) => {
          if (!pointers.current.has(e.pointerId)) return;
          // Pointer capture targets the SVG, so hit-test the release position for stations.
          if (!moved.current) {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = view.x + (e.clientX - rect.left - rect.width / 2) * scale;
            const y = view.y + (e.clientY - rect.top - rect.height / 2) * scale;
            const hits = city.stations
              .filter(canSelect)
              .map((station) => ({
                station,
                distance: stationMarkerDistance(station, spans.get(station.id), [x, y]),
                radius: Math.max((interchanges.has(station.id) ? 8.8 : 5.7) + 7, scale * 9),
              }))
              .filter(({ distance, radius }) => distance <= radius)
              .sort((a, b) => a.distance - b.distance);
            if (hits[0]) selectStation(hits[0].station);
            else dismissStation();
          }
          pointers.current.delete(e.pointerId);
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          moved.current = true;
        }}
      >
        <defs>
          <pattern id={`dots-${city.id}`} width="40" height="40" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1.2" fill="#c9cfd8" opacity=".5" />
          </pattern>
        </defs>
        <rect
          x={view.x - view.width / 2}
          y={view.y - height / 2}
          width={view.width}
          height={height}
          fill={`url(#dots-${city.id})`}
        />
        {river && (
          <g pointerEvents="none">
            <path
              d={cubicPath(river.points)}
              fill="none"
              stroke="#d9ecfb"
              strokeWidth={river.width}
            />
            <text
              x={river.label.point[0]}
              y={river.label.point[1]}
              fill="#6f9fc7"
              fontSize="20"
              transform={`rotate(${river.label.angle} ${river.label.point.join(' ')})`}
            >
              {t(river.name)}
            </text>
          </g>
        )}
        {networkLayer}
        <g pointerEvents="none">
          {labels.map(({ station: s, x, y, fontSize, quiet }) => (
            <text
              key={s.id}
              x={x}
              y={y}
              fontSize={fontSize}
              fontWeight={interchanges.has(s.id) ? 650 - quiet * 100 : 500 - quiet * 100}
              fill={
                progress.stations.get(s.id)?.visited
                  ? blend('#0043b3', '#32465e', quiet)
                  : interchanges.has(s.id)
                    ? '#212c41'
                    : '#465166'
              }
              opacity={route && !routeStations.has(s.id) ? 0.35 : 1}
              stroke={COLOR.halo}
              strokeWidth={Math.max(4, scale * 2.8)}
              paintOrder="stroke"
              strokeLinejoin="round"
            >
              {stationNames.get(s.id)}
            </text>
          ))}
        </g>
      </svg>
      {selected && canSelect(selected) && (
        <div className="station-popover">
          <button
            className="icon-btn small"
            aria-label={t('关闭站点详情')}
            onClick={dismissStation}
          >
            <X size={15} />
          </button>
          <h3>{name(selected)}</h3>
          <div className="station-lines">
            {network.stationLines.get(selected.id)!.map((l) => (
              <span className="line-tag" key={l.id} style={lineStyle(l.color)}>
                {name({ names: l.shortNames })}
              </span>
            ))}
          </div>
          <p className={`station-status ${selectedLit ? 'lit' : ''}`}>
            <span className="dot" />
            {selectedState?.visited
              ? t('已点亮 · 上下车过')
              : selectedState?.transferred
                ? t('已点亮 · 换乘过')
                : selectedState?.passed
                  ? t('仅途经过 · 尚未点亮')
                  : t('未点亮')}
            {!selectedState?.visited && (
              <button className="light-station" onClick={() => onStation(selected)}>
                <Plus size={14} />
                {t('点亮本站')}
              </button>
            )}
          </p>
          <div className="popover-actions">
            <button
              onClick={() => {
                onSetEndpoint(selected.id, 'from');
                dismissStation();
              }}
            >
              {t('从这里出发')}
            </button>
            <button
              onClick={() => {
                onSetEndpoint(selected.id, 'to');
                dismissStation();
              }}
            >
              {t('到这里去')}
            </button>
          </div>
          {manualStationIds.has(selected.id) && (
            <button className="popover-undo" onClick={() => onUnlightStation(selected)}>
              <RotateCcw size={12} />
              {t('取消单站点亮')}
            </button>
          )}
        </div>
      )}
      <div className="map-ctl">
        {!mobile && (
          <button
            className="ctl"
            aria-label={expanded ? t('退出全屏地图') : t('展开地图')}
            title={expanded ? t('退出全屏') : t('全屏')}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <X size={18} /> : <Maximize2 size={16} />}
          </button>
        )}
        {onToggleBottomDock ? (
          <div className="ctl-group ctl-toggles">
            <button
              className={labelsOn ? 'active' : undefined}
              aria-pressed={labelsOn}
              aria-label={t('显示站名')}
              title={t('站名')}
              onClick={() => setLabelsOn(!labelsOn)}
            >
              <span className="aa">Aa</span>
            </button>
            <button
              className={bottomDockOpen ? 'active' : undefined}
              aria-expanded={!!bottomDockOpen}
              aria-label={bottomDockOpen ? t('收起图例与线路') : t('展开图例与线路')}
              title={t('图例与线路')}
              onClick={onToggleBottomDock}
            >
              {bottomDockOpen ? <PanelBottomClose size={18} /> : <PanelBottomOpen size={18} />}
            </button>
          </div>
        ) : (
          <button
            className={labelsOn ? 'ctl active' : 'ctl'}
            aria-pressed={labelsOn}
            aria-label={t('显示站名')}
            title={t('站名')}
            onClick={() => setLabelsOn(!labelsOn)}
          >
            <span className="aa">Aa</span>
          </button>
        )}
        <div className="ctl-group">
          <button
            className="zoom"
            aria-label={t('放大地图')}
            title={t('放大')}
            onClick={() => zoom(0.78)}
          >
            <Plus size={18} />
          </button>
          <button
            className="zoom"
            aria-label={t('缩小地图')}
            title={t('缩小')}
            onClick={() => zoom(1.28)}
          >
            <Minus size={18} />
          </button>
          <button aria-label={t('查看完整线网')} title={t('完整线网')} onClick={() => fit()}>
            <Focus size={17} />
          </button>
          <button
            aria-label={t('回到市中心')}
            title={t('回到市中心')}
            onClick={() => {
              centered.current = true;
              setView(home);
            }}
          >
            <LocateFixed size={17} />
          </button>
        </div>
      </div>
    </div>
  );
}
