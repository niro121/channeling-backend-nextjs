'use client';

import { useState } from 'react';
import type { CenterRow } from '@/types/collection-centres';
import { count, rs } from './format';
import { DISTRICTS, MAP_HEIGHT, MAP_WIDTH, project } from './south-map-data';
import { cn } from './ui';
import { usePhone } from './use-phone';

export type Town = { name: string; x: number; y: number; value: number; net: number; count: number; centres: number };
type Measure = 'net' | 'hospitalFee' | 'centerFee' | 'count';

/** Centres grouped by town, biggest first so small circles are drawn on top. */
export function townsOf(centres: CenterRow[], by: Measure): Town[] {
  const towns = new Map<string, Town & { lat: number; lng: number }>();
  for (const c of centres) {
    if (!c.place) continue;
    const t = towns.get(c.place.name) ?? { name: c.place.name, x: 0, y: 0, value: 0, net: 0, count: 0, centres: 0, lat: 0, lng: 0 };
    towns.set(t.name, { ...t, value: t.value + c[by], net: t.net + c.net, count: t.count + c.count, centres: t.centres + 1, lat: t.lat + c.place.lat, lng: t.lng + c.place.lng });
  }
  return [...towns.values()].map((t) => ({ ...t, ...project(t.lat / t.centres, t.lng / t.centres) })).sort((a, b) => b.value - a.value);
}

const MAX_RADIUS = 46;

/** Names for the biggest towns, skipping any that would sit on another name. */
function labels(towns: (Town & { r: number })[], selected: string | null, font: number) {
  const placed: { x0: number; x1: number; y: number }[] = [];
  return [...towns].sort((a, b) => Number(b.name === selected) - Number(a.name === selected)).flatMap((t) => {
    const width = t.name.length * font * 0.56;
    for (const left of [false, true]) {
      const x = left ? t.x - t.r - 6 : t.x + t.r + 6;
      const box = { x0: left ? x - width : x, x1: left ? x : x + width, y: t.y };
      const hitsName = placed.some((p) => Math.abs(p.y - box.y) < font * 1.1 && box.x0 < p.x1 && box.x1 > p.x0);
      const hitsTown = towns.some((o) => o !== t && Math.abs(o.y - t.y) < o.r + font * 0.4 && box.x0 < o.x + o.r && box.x1 > o.x - o.r);
      if (box.x0 < 0 || box.x1 > MAP_WIDTH || hitsName || (hitsTown && t.name !== selected)) continue;
      placed.push(box);
      return [{ name: t.name, x, y: t.y, anchor: left ? ('end' as const) : ('start' as const) }];
    }
    return [];
  });
}

type Props = { towns: Town[]; label: string; format: (n: number) => string; selected: string | null; onSelect: (name: string) => void };

/** Galle and Matara with one circle per town; the area of the circle is its share. */
export function SouthMap({ towns, label, format, selected, onSelect }: Props) {
  const [over, setOver] = useState<string | null>(null);
  // The map is drawn 1000 wide and shrinks to fit, so a phone needs bigger names and circles.
  const phone = usePhone();
  const font = phone ? 42 : 24;
  const max = Math.max(1, ...towns.map((t) => t.value));
  const drawn = towns.map((t) => ({ ...t, r: Math.max(phone ? 16 : 7, Math.sqrt(Math.max(0, t.value) / max) * MAX_RADIUS) }));
  const tip = drawn.find((t) => t.name === over);
  return (
    <div className="relative overflow-hidden rounded-xl border bg-sky-50">
      <svg viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`} className="block w-full" role="group" aria-label={`Map of the south: ${label} by town`}>
        {DISTRICTS.map((d) => (
          <path key={d.name} d={d.path} className={d.name === 'Galle' || d.name === 'Matara' ? 'fill-white' : 'fill-secondary'} stroke="hsl(var(--border))" strokeWidth={2} />
        ))}
        {drawn.map((t) => (
          <circle
            key={t.name}
            cx={t.x}
            cy={t.y}
            r={t.r}
            role="button"
            tabIndex={0}
            aria-pressed={selected === t.name}
            aria-label={`${t.name}: ${format(t.value)}, ${count(t.centres)} ${t.centres === 1 ? 'centre' : 'centres'}`}
            className={cn('cursor-pointer fill-primary stroke-white outline-none transition-opacity focus-visible:stroke-foreground', selected && selected !== t.name && 'opacity-30')}
            fillOpacity={over === t.name || selected === t.name ? 0.95 : 0.7}
            strokeWidth={3}
            onMouseEnter={() => setOver(t.name)}
            onMouseLeave={() => setOver(null)}
            onFocus={() => setOver(t.name)}
            onBlur={() => setOver(null)}
            onClick={() => onSelect(t.name)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' && e.key !== ' ') return;
              e.preventDefault();
              onSelect(t.name);
            }}
          />
        ))}
        {labels(drawn, selected, font).map((l) => (
          <text
            key={l.name}
            x={l.x}
            y={l.y}
            textAnchor={l.anchor}
            dominantBaseline="central"
            fontSize={font}
            className="pointer-events-none fill-foreground stroke-white font-medium"
            strokeWidth={5}
            paintOrder="stroke"
          >
            {l.name}
          </text>
        ))}
      </svg>
      {tip && (
        <div
          className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-lg"
          style={{
            left: `${(tip.x / MAP_WIDTH) * 100}%`,
            top: `${(tip.y / MAP_HEIGHT) * 100}%`,
            transform: `translate(${tip.x > MAP_WIDTH * 0.6 ? 'calc(-100% - 12px)' : '12px'}, ${tip.y > MAP_HEIGHT * 0.6 ? 'calc(-100% - 12px)' : '12px'})`
          }}
        >
          <p className="font-medium">{tip.name}</p>
          <p className="text-muted-foreground">
            {count(tip.centres)} {tip.centres === 1 ? 'centre' : 'centres'} · count {count(tip.count)}
          </p>
          <p className="font-medium tabular-nums">{rs(tip.net)} net</p>
        </div>
      )}
    </div>
  );
}
