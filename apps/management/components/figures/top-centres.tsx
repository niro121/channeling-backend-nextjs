'use client';

import { ArrowLeftRight, ArrowUpRight, Layers, Scale, Star, type LucideIcon } from 'lucide-react';
import type { CenterRow, CollectionCentresData } from '@/types/collection-centres';
import { count, pct, rsShort } from './format';
import { Card } from './ui';

type Measure = 'net' | 'hospitalFee' | 'centerFee' | 'count';
export const TOP = 20;

const sum = (list: CenterRow[], key: Measure) => list.reduce((t, c) => t + c[key], 0);
const ranked = (list: CenterRow[], key: Measure | 'previousNet') => list.filter((c) => c[key] > 0).sort((a, b) => b[key] - a[key]);

/** How much of the whole each group of centres brings, best first. */
export function groups(centres: CenterRow[], key: Measure) {
  const list = ranked(centres, key);
  const total = sum(list, key);
  return [
    { label: 'Top 5', from: 0, to: 5 },
    { label: '6 to 10', from: 5, to: 10 },
    { label: '11 to 20', from: 10, to: TOP },
    { label: `Other ${count(Math.max(0, list.length - TOP))}`, from: TOP, to: list.length }
  ].map((g) => ({ label: g.label, value: sum(list.slice(g.from, g.to), key), share: total > 0 ? sum(list.slice(g.from, g.to), key) / total : 0 }));
}

/** Plain facts about the net total. Nothing here is a guess: each one is counted from the figures on the page. */
export function facts(data: CollectionCentresData) {
  const list = ranked(data.centres, 'net');
  const total = sum(list, 'net');
  const found: { icon: LucideIcon; title: string; text: string }[] = [];
  if (list.length <= TOP || total <= 0) return found;

  let most = 0;
  for (let running = 0; running < total * 0.8; most++) running += list[most].net;
  found.push({ icon: Layers, title: `${count(most)} centres bring 80%`, text: `The other ${count(list.length - most)} active centres bring the last 20% together.` });

  const [first] = list;
  if (first.net / total >= 0.1) found.push({ icon: Star, title: `One centre brings ${pct(first.net / total, 1)}`, text: `${first.name}: ${rsShort(first.net)}. A fall there would show in the whole total.` });

  const top = sum(list.slice(0, TOP), 'net') / TOP;
  const rest = sum(list.slice(TOP), 'net') / (list.length - TOP);
  found.push({ icon: Scale, title: `Top ${TOP} average: ${(top / rest).toFixed(1)}× the rest`, text: `${rsShort(top)} a centre, against ${rsShort(rest)}.` });

  // A day or two says little about a rise or fall.
  if (!data.comparable || data.missingDays > 0 || data.range.days < 7) return found;
  const before = ranked(data.centres, 'previousNet');
  // Falls are left to the Alerts tab: against one earlier period, a one-off big week looks like a fall.
  const up = data.centres.reduce((a, b) => (b.net - b.previousNet > a.net - a.previousNet ? b : a));
  const ranks = (c: CenterRow) => {
    const [was, is] = [before.indexOf(c) + 1, list.indexOf(c) + 1];
    if (was === is) return `still number ${is}`;
    return `${was ? `was number ${was}` : 'sent nothing before'}, ${is ? `now number ${is}` : 'sends nothing now'}`;
  };
  if (up.net > up.previousNet) found.push({ icon: ArrowUpRight, title: `Biggest rise: ${rsShort(up.net - up.previousNet)}`, text: `${up.name}, ${ranks(up)}.` });

  const joined = list.slice(0, TOP).filter((c) => !before.slice(0, TOP).includes(c));
  const left = before.slice(0, TOP).filter((c) => !list.slice(0, TOP).includes(c));
  const names = (l: CenterRow[]) => l[0].name + (l.length > 1 ? ` and ${l.length - 1} more` : '');
  if (left.length && joined.length) found.push({ icon: ArrowLeftRight, title: `${count(left.length)} left the top ${TOP}`, text: `Out: ${names(left)}. In: ${names(joined)}.` });
  return found;
}

const SHADES = [1, 0.7, 0.45, 0.18];

/** What the best 20 centres bring, and what stands out. */
export function TopCentres({ data, by, label, format }: { data: CollectionCentresData; by: Measure; label: string; format: (n: number) => string }) {
  const active = ranked(data.centres, by).length;
  if (active <= TOP) return null;
  const parts = groups(data.centres, by);
  const top = parts.slice(0, 3).reduce((t, g) => ({ value: t.value + g.value, share: t.share + g.share }), { value: 0, share: 0 });
  return (
    <Card className="min-w-0 px-5 py-4">
      <div className="grid items-center gap-x-8 gap-y-3 lg:grid-cols-[auto_1fr]">
        <div>
          <h2 className="text-sm font-medium text-muted-foreground">The best {TOP} centres bring</h2>
          <p className="flex items-baseline gap-2">
            <span className="text-3xl font-bold tabular-nums tracking-tight">{pct(top.share, 1)}</span>
            <span className="text-sm text-muted-foreground">of {label.toLowerCase()}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {format(top.value)} · {TOP} of {count(active)} active centres
          </p>
        </div>
        <div className="min-w-0">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
            {parts.map((g, i) => (
              <span key={g.label} style={{ background: `hsl(var(--primary) / ${SHADES[i]})`, flexGrow: g.share, flexBasis: 0 }} />
            ))}
          </div>
          <dl className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {parts.map((g, i) => (
              <div key={g.label} className="min-w-0">
                <dt className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: `hsl(var(--primary) / ${SHADES[i]})` }} aria-hidden />
                  {g.label}
                </dt>
                <dd className="font-semibold tabular-nums">{pct(g.share, 1)}</dd>
                <dd className="truncate text-xs tabular-nums text-muted-foreground">{format(g.value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <h3 className="mt-4 border-t pt-3 text-sm font-medium">What stands out in the net total</h3>
      <ul className="mt-2.5 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
        {facts(data).map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex min-w-0 gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden>
              <Icon className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-xs text-muted-foreground">{text}</span>
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
