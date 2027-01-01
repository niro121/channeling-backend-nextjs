'use client';

import { useState } from 'react';
import type { AlertsData } from '@/types/alerts';
import type { CollectionCentresData } from '@/types/collection-centres';
import { AlertsPanel, needsAction } from './alerts';
import { CentreList } from './centre-list';
import { CentreTotals } from './centre-totals';
import { DateRangeBar } from './date-range-bar';
import { Audit, lastRead, Warnings } from './report-state';
import { canCompare, TrendCard } from './trend-chart';
import { cn, Notice } from './ui';
import { useDates } from './use-dates';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'centres', label: 'Centres' },
  { id: 'alerts', label: 'Alerts' }
] as const;

/** The Collection centres page. Alerts are for all dates, so they load beside the figures. */
export function CollectionCentresView({ data, alerts }: { data: CollectionCentresData; alerts: AlertsData | null }) {
  const { loading, change, refresh } = useDates();
  const [showCentres, setShowCentres] = useState(false);
  const [wantCompare, setCompare] = useState(false);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('overview');
  const open = alerts?.alerts.filter(needsAction).length ?? 0;
  const noneIn = data.missingDays === data.range.days;
  const comparing = wantCompare && canCompare(data);
  const compared = data.comparable && data.missingDays === 0;
  return (
    <div className={cn('mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <div role="tablist" aria-label="Collection centres" className="flex gap-6 border-b">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={cn(
              '-mb-px border-b-2 px-1 pb-2.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === t.id ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'alerts' && open > 0 && (
              <span className="ml-1.5 rounded-full bg-destructive px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white">
                {open}
                <span className="sr-only"> need action</span>
              </span>
            )}
          </button>
        ))}
      </div>
      {tab === 'alerts' ? (
        <AlertsPanel data={alerts} />
      ) : (
        <>
          <DateRangeBar range={data.range} note={lastRead(data)} compared={compared} highlight={tab === 'overview' && comparing} loading={loading} onChange={change} onRefresh={refresh} />
          <Warnings data={data} />
          {data.lastReadAt === null ? (
            <Notice>No figures have been read from Altrumo yet.</Notice>
          ) : noneIn ? (
            <Notice>{data.range.days === 1 ? 'This day hasn’t' : 'These days haven’t'} been read from Altrumo yet.</Notice>
          ) : tab === 'centres' ? (
            <CentreList data={data} />
          ) : (
            <>
              <CentreTotals data={data} />
              {data.series.length > 1 && <TrendCard data={data} compare={comparing} onCompare={setCompare} centres={showCentres} onCentres={setShowCentres} />}
              <Audit data={data} of="centre" />
            </>
          )}
        </>
      )}
    </div>
  );
}
