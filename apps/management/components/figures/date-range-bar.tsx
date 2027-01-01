'use client';

import { useState } from 'react';
import { CalendarRange, Loader2, RefreshCw } from 'lucide-react';
import { Button, cn, Input } from './ui';

/** Today in Colombo as YYYY-MM-DD. */
const colomboToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo' }).format(new Date());

const utc = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const shift = (ymd: string, days: number) => new Date(utc(ymd).getTime() + days * 86_400_000).toISOString().slice(0, 10);
const formatDay = (ymd: string) =>
  utc(ymd).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC', ...(ymd.slice(0, 4) === colomboToday().slice(0, 4) ? {} : { year: 'numeric' }) });
export const span = (from: string, to: string) => (from === to ? formatDay(from) : `${formatDay(from)} – ${formatDay(to)}`);

const presets = (today: string) => [
  { label: 'Today', from: today, to: today },
  { label: 'Yesterday', from: shift(today, -1), to: shift(today, -1) },
  { label: '7 days', from: shift(today, -6), to: today },
  { label: '30 days', from: shift(today, -29), to: today },
  { label: 'This month', from: `${today.slice(0, 8)}01`, to: today }
];

/** These figures only look back. */
const pastPresets = (today: string) => {
  const thisMonth = `${today.slice(0, 8)}01`;
  const lastMonthEnd = shift(thisMonth, -1);
  return [
    ...presets(today),
    { label: 'Last month', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
    // Whole months, so the first one isn't cut short.
    { label: '12 months', from: new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 12, 1)).toISOString().slice(0, 10), to: today }
  ];
};

/** The previous period's colour. Checked against the green for colour-blind readers. */
export const PREVIOUS = '#eb6834';

type Props = {
  range: { from: string; to: string; previousFrom: string; previousTo: string };
  /** Left out when there is nothing to compare with. */
  compared?: boolean;
  /** The previous period is drawn on the page, so its dates take its colour. */
  highlight?: boolean;
  /** Shown at the end of the dates line */
  note?: React.ReactNode;
  loading: boolean;
  onChange: (from: string, to: string) => void;
  onRefresh: () => void;
};

export function DateRangeBar({ range, compared = true, highlight = false, note, loading, onChange, onRefresh }: Props) {
  const options = pastPresets(colomboToday());
  const active = options.find((p) => p.from === range.from && p.to === range.to)?.label;
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const chip = (on: boolean) =>
    cn(
      'flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
      on ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-secondary'
    );

  return (
    <div className="flex flex-col gap-2">
      <div className="chip-scroller -mx-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0 sm:[mask-image:none]">
        {options.map((p) => (
          <button
            key={p.label}
            type="button"
            className={chip(active === p.label && !custom)}
            onClick={() => {
              setCustom(false);
              onChange(p.from, p.to);
            }}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className={chip(custom || !active)}
          aria-expanded={custom}
          onClick={() => {
            setFrom(range.from);
            setTo(range.to);
            setCustom((v) => !v);
          }}
        >
          <CalendarRange className="h-4 w-4" aria-hidden />
          Custom
        </button>
        <button type="button" className={cn(chip(false), 'sm:ml-auto')} disabled={loading} onClick={onRefresh}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
          Refresh
        </button>
      </div>
      {custom && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-3">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            From
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            To
            <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
          <Button
            disabled={!from || !to || to < from}
            onClick={() => {
              setCustom(false);
              onChange(from, to);
            }}
          >
            Apply
          </Button>
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-x-4 text-sm text-muted-foreground">
        <p>
          <span className="font-medium text-foreground">{span(range.from, range.to)}</span>
        {(compared || highlight) && (
          <>
            {' '}
            · compared with{' '}
            {/* A darker step of the line's orange, so small text stays readable. */}
            <span className={cn(highlight && 'font-semibold text-[#c2410c]')}>
              {highlight && <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: PREVIOUS }} aria-hidden />}
              {span(range.previousFrom, range.previousTo)}
            </span>
          </>
        )}
        </p>
        {note && <p>{note}</p>}
      </div>
    </div>
  );
}
