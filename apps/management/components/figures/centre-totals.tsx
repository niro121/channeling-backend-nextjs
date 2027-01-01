'use client';

import { Banknote, Hospital, MapPin, Store, TestTubes, type LucideIcon } from 'lucide-react';
import type { CentreTotals as Totals, CollectionCentresData } from '@/types/collection-centres';
import { share } from './centre-list';
import { ChangePill, count, pct, rs, rsShort } from './format';
import { Card, cn } from './ui';

const HOSPITAL = 'hsl(var(--primary))';
const CENTRES = 'hsl(var(--primary) / 0.35)';

type FigureProps = { icon: LucideIcon; label: string; value: string; exact?: string; hint?: React.ReactNode; large?: boolean; badge?: string; color?: string };

export function Figure({ icon: Icon, label, value, exact, hint, large, badge, color }: FigureProps) {
  return (
    <dl className="flex min-w-0 items-start gap-2.5">
      <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary', badge)} style={{ background: color }} aria-hidden>
        <Icon className="h-[18px] w-[18px]" />
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd title={exact} className={cn('whitespace-nowrap tabular-nums tracking-tight', large ? 'text-2xl font-bold' : 'text-lg font-semibold leading-8')}>{value}</dd>
        {hint && <dd className="flex items-center flex-wrap gap-x-1.5 text-xs sm:flex-nowrap sm:whitespace-nowrap text-muted-foreground">{hint}</dd>}
      </div>
    </dl>
  );
}

/** The headline figures in one row: the net total, how it is shared, and how much work came from how many centres. */
export function CentreTotals({ data }: { data: CollectionCentresData }) {
  const { totals } = data;
  // Totals with days missing would look like a fall.
  const previous = data.missingDays === 0 ? data.previous : null;
  const change = (key: keyof Totals) => previous && <ChangePill value={previous[key] > 0 ? (totals[key] - previous[key]) / previous[key] : null} />;
  const centres = share(totals);
  const part = (of: number, key: 'hospitalFee' | 'centerFee') => (
    <>
      {pct(of, 1)} share {change(key)}
    </>
  );

  return (
    <Card className="grid grid-cols-2 gap-x-3 gap-y-4 px-4 py-4 sm:grid-cols-[1fr_auto_auto] sm:gap-x-5 sm:px-5 xl:grid-cols-[auto_minmax(0,1fr)_auto_auto] xl:[&>*+*]:border-l xl:[&>*+*]:pl-5">
      <div className="col-span-2 sm:col-span-1">
        <Figure large icon={Banknote} label="Net total" value={rsShort(totals.net)} exact={rs(totals.net)} hint={change('net')} />
      </div>
      {/* In a narrow window this takes a second row of its own. */}
      <div className="col-span-2 sm:order-last sm:col-span-3 xl:order-none xl:col-span-1">
        <div className="grid grid-cols-2 gap-x-3 sm:gap-4">
          {/* These badges take the bar's colours, so they are its key too. */}
          <Figure icon={Hospital} badge="text-primary-foreground" color={HOSPITAL} label="Hospital fee" value={rsShort(totals.hospitalFee)} exact={rs(totals.hospitalFee)} hint={centres === null ? change('hospitalFee') : part(1 - centres, 'hospitalFee')} />
          <Figure icon={Store} badge="text-foreground" color={CENTRES} label="Centres’ income" value={rsShort(totals.centerFee)} exact={rs(totals.centerFee)} hint={centres === null ? change('centerFee') : part(centres, 'centerFee')} />
        </div>
        {centres !== null && (
          <div className="mt-2.5 flex h-1.5 gap-0.5" aria-hidden>
            <span className="rounded-l-full" style={{ background: HOSPITAL, flexGrow: 1 - centres }} />
            <span className="rounded-r-full" style={{ background: CENTRES, flexGrow: centres }} />
          </div>
        )}
      </div>
      <Figure icon={TestTubes} label="Count" value={count(totals.count)} hint={change('count')} />
      <Figure icon={MapPin} label="Active centres" value={count(totals.centres)} hint={change('centres')} />
    </Card>
  );
}
