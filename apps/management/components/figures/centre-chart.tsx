'use client';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from 'recharts';
import { rs } from './format';

type Point = { bucket: string; net: number; missing: boolean };

/** "2026-12-23" → 23 Dec, "2026-12" → Dec 2026 */
export function bucketLabel(bucket: string): string {
  const [y, m, d] = bucket.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d || 1));
  return date.toLocaleDateString('en-GB', { ...(d ? { day: 'numeric' } : { year: 'numeric' }), month: 'short', timeZone: 'UTC' });
}

export const short = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1).replace(/\.0$/, '')}M` : Math.abs(v) >= 1000 ? `${Math.round(v / 1000)}k` : String(v));

function Tip({ active, payload, measure }: Partial<TooltipContentProps<number, string>> & { measure: string }) {
  const point = payload?.[0]?.payload as Point | undefined;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-lg">
      <p className="font-medium">{bucketLabel(point.bucket)}</p>
      <p className="text-muted-foreground">
        {measure} <span className="font-medium text-foreground tabular-nums">{point.missing ? 'not read yet' : rs(point.net)}</span>
      </p>
    </div>
  );
}

/** An amount per day or month. */
export function CentreChart({ points, height = 220, label, measure = 'Net total' }: { points: Point[]; height?: number; label: string; measure?: string }) {
  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={points} margin={{ left: 0, right: 8, top: 8 }} barCategoryGap={2}>
          <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
          <XAxis dataKey="bucket" tickFormatter={bucketLabel} tickLine={false} axisLine={false} fontSize={11} minTickGap={24} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} width={44} tickFormatter={short} />
          <Tooltip content={<Tip measure={measure} />} cursor={{ fill: 'hsl(var(--secondary))' }} />
          <Bar dataKey="net" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
