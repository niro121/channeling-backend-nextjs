'use client';

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import type { CollectionCentresData, TrendPoint } from '@/types/collection-centres';
import { bucketLabel, short } from './centre-chart';
import { PREVIOUS, span } from './date-range-bar';
import { ChangePill, count, rs } from './format';
import { Card, cn } from './ui';

const CENTRES = '#2a78d6';

type Point = TrendPoint & Record<'done' | 'open' | 'centresDone' | 'centresOpen', number | null>;

/** Splits this period's line: solid for what is finished, dashed for the step into today or this month. */
export function split(points: TrendPoint[]): Point[] {
  return points.map((p, i) => {
    const step = p.soFar || points[i + 1]?.soFar;
    return { ...p, done: p.soFar ? null : p.net, open: step ? p.net : null, centresDone: p.soFar ? null : p.centres, centresOpen: step ? p.centres : null };
  });
}

/** With the year, also for a day. */
const full = (bucket: string) => (bucket.length > 7 ? `${bucketLabel(bucket)} ${bucket.slice(0, 4)}` : bucketLabel(bucket));

function Tip({ active, payload, compare, centres: withCentres, format }: Partial<TooltipContentProps<number, string>> & { compare: boolean; centres: boolean; format: (n: number) => string }) {
  const p = payload?.[0]?.payload as Point | undefined;
  if (!active || !p) return null;
  const row = (name: string, value: number | null, centres: number | null) => (
    <p className="flex justify-between gap-4 text-muted-foreground">
      {name} <span className="font-medium text-foreground tabular-nums">{value === null ? 'not in yet' : format(value)}</span>
      {withCentres && centres !== null && <span className="ml-auto text-foreground tabular-nums">{count(centres)} centres</span>}
    </p>
  );
  return (
    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-lg">
      {row(`${full(p.bucket)}${p.soFar ? ' so far' : ''}`, p.net, p.centres)}
      {compare && row(`${full(p.previousBucket)}${p.soFar && p.bucket.length === 7 ? ', same days' : ''}`, p.previous, p.previousCentres)}
      {compare && !p.soFar && p.net !== null && p.previous !== null && p.previous > 0 && <ChangePill value={(p.net - p.previous) / p.previous} />}
    </div>
  );
}

const Key = ({ color, dashed, children }: { color: string; dashed?: boolean; children: React.ReactNode }) => (
  <span className="flex items-center gap-1.5">
    <svg width="18" height="4" aria-hidden>
      <line x1="0" x2="18" y1="2" y2="2" stroke={color} strokeWidth="2" strokeDasharray={dashed ? '4 3' : undefined} />
    </svg>
    {children}
  </span>
);

/** Whether any of the previous period can be drawn. */
export const canCompare = (data: Pick<CollectionCentresData, 'series'>) => data.series.length > 1 && data.series.some((p) => p.previous !== null);

/** The centres' scale, in four even steps. It leaves their line in the lower part, clear of the net total. */
export function centreTicks(max: number): number[] {
  const unit = max < 40 ? 5 : 25;
  const step = Math.max(1, Math.ceil((max * 0.7) / unit)) * unit;
  return [0, 1, 2, 3, 4].map((i) => i * step);
}

type Data = Pick<CollectionCentresData, 'range' | 'monthly' | 'series'>;
type Panel = { measure: string; format: (n: number) => string; series: TrendPoint[] };
type Props = {
  data: Data;
  /** What the line shows */
  measure?: string;
  format?: (n: number) => string;
  /** A second measure for the same dates, drawn below with its own scale */
  also?: Panel;
  compare: boolean;
  onCompare: (on: boolean) => void;
  centres?: boolean;
  /** Left out where there are no centres to show */
  onCentres?: (on: boolean) => void;
};

const GREEN = 'hsl(var(--primary))';

/** Both periods added up; null while any part of either is missing. */
export function bothTotals(series: TrendPoint[]): { now: number; before: number } | null {
  let [now, before] = [0, 0];
  for (const p of series) {
    if (p.net === null || p.previous === null) return null;
    now += p.net;
    before += p.previous;
  }
  return { now, before };
}

/** The net total, or other measures, as lines over the chosen dates, with the previous period and the active centres as options. */
export function TrendCard({ data, measure = 'Net total', format = rs, also, compare, onCompare, centres = false, onCentres }: Props) {
  const { range, monthly } = data;
  const comparable = canCompare(data);
  const missing = data.series.some((p) => (p.net === null && !(p.soFar && !monthly)) || (compare && p.previous === null));
  const panels: Panel[] = [{ measure, format, series: data.series }, ...(also ? [also] : [])];
  // Two graphs share one key, so it only names the dates.
  const key = also ? '' : `${measure}, `;
  return (
    <Card className="min-w-0 px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <h2 className="mr-auto font-semibold tracking-tight">
          {measure}
          {also && ` and ${also.measure.toLowerCase()}`} by {monthly ? 'month' : 'day'}
        </h2>
        {onCentres && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={centres} onChange={(e) => onCentres(e.target.checked)} className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]" />
            Show active centres
          </label>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={compare}
          disabled={!comparable}
          title={comparable ? undefined : 'The previous period isn’t in yet'}
          className="flex items-center gap-2 rounded-full text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50"
          onClick={() => onCompare(!compare)}
        >
          <span className={cn('flex h-5 w-9 items-center rounded-full p-0.5 transition-colors', compare ? 'bg-primary' : 'bg-muted-foreground/30')}>
            <span className={cn('h-4 w-4 rounded-full bg-white shadow transition-transform', compare && 'translate-x-4')} />
          </span>
          Compare with previous period
        </button>
      </div>
      {panels.map((p, i) => (
        <Lines key={p.measure} panel={p} data={data} compare={compare} centres={centres && i === 0} height={also ? 200 : 260} />
      ))}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <Key color={GREEN}>
          {key}
          {span(range.from, range.to)}
        </Key>
        {data.series.some((p) => p.soFar && p.net !== null) && (
          <Key color={GREEN} dashed>
            {monthly ? 'This month so far' : 'Today so far'}
          </Key>
        )}
        {compare && (
          <Key color={PREVIOUS}>
            {key}
            {span(range.previousFrom, range.previousTo)}
          </Key>
        )}
        {centres && <Key color={CENTRES}>Active centres (right scale), {span(range.from, range.to)}</Key>}
        {missing && <span>{monthly ? 'Months' : 'Days'} that aren’t fully in yet are left out.</span>}
      </div>
    </Card>
  );
}

function Lines({ panel: { measure, format, series }, data: { range, monthly }, compare, centres, height }: { panel: Panel; data: Data; compare: boolean; centres: boolean; height: number }) {
  const points = split(series);
  const dot = points.length > 45 ? 0 : 3;
  const line = { type: 'linear' as const, strokeWidth: 2, isAnimationActive: false, activeDot: { r: 5 } };
  const yAxis = { tickLine: false, axisLine: false, fontSize: 11, width: 44 };
  const ticks = centreTicks(Math.max(0, ...points.map((p) => p.centres ?? 0)));
  const totals = compare ? bothTotals(series) : null;
  return (
    <>
      <div className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
        <span className="flex flex-wrap items-center gap-x-1.5">
          {format === rs ? `${measure} (Rs)` : measure}
          {totals && (
            <>
              <span className="whitespace-nowrap font-medium text-foreground tabular-nums">{format(totals.now)}</span>
              <span className="whitespace-nowrap">
                before <span className="font-medium text-foreground tabular-nums">{format(totals.before)}</span>
              </span>
              {totals.before > 0 && <ChangePill value={(totals.now - totals.before) / totals.before} />}
            </>
          )}
        </span>
        {centres && <span className="shrink-0 self-end">Active centres</span>}
      </div>
      <div role="img" aria-label={`${measure}${centres ? ' and active centres' : ''} by ${monthly ? 'month' : 'day'}, ${span(range.from, range.to)}`}>
        <ResponsiveContainer width="100%" height={height}>
          {/* Pointing at a date in one graph shows it in the other too. */}
          <LineChart data={points} syncId="trend" margin={{ left: 0, right: centres ? 0 : 16, top: 8 }}>
            <CartesianGrid yAxisId="net" vertical={false} stroke="hsl(var(--border))" />
            <XAxis dataKey="bucket" tickFormatter={bucketLabel} tickLine={false} axisLine={false} fontSize={11} interval="preserveStartEnd" minTickGap={monthly ? 4 : 24} padding={{ left: 12, right: 12 }} />
            <YAxis yAxisId="net" {...yAxis} tickFormatter={short} domain={[0, 'auto']} allowDecimals={false} />
            {centres && <YAxis yAxisId="centres" orientation="right" {...yAxis} ticks={ticks} domain={[0, ticks[4]]} />}
            <Tooltip content={<Tip compare={compare} centres={centres} format={format} />} cursor={{ stroke: 'hsl(var(--border))' }} />
            {centres && <Line {...line} yAxisId="centres" dataKey="centresOpen" stroke={CENTRES} strokeDasharray="4 4" dot={{ r: dot, fill: 'white', strokeDasharray: '0' }} />}
            {centres && <Line {...line} yAxisId="centres" dataKey="centresDone" stroke={CENTRES} dot={{ r: dot, fill: CENTRES, strokeWidth: 0 }} />}
            {compare && <Line {...line} yAxisId="net" dataKey="previous" stroke={PREVIOUS} dot={{ r: dot, fill: PREVIOUS, strokeWidth: 0 }} />}
            <Line {...line} yAxisId="net" dataKey="open" stroke={GREEN} strokeDasharray="4 4" dot={{ r: dot, fill: 'white', strokeDasharray: '0' }} />
            <Line {...line} yAxisId="net" dataKey="done" stroke={GREEN} dot={{ r: dot, fill: GREEN, strokeWidth: 0 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  );
}
