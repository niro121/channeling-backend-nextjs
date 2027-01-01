import { cache } from 'react';
import Link from 'next/link';
import { Star } from 'lucide-react';
import { ChangePill, count, ModuleCard, rs, rsShort } from '@/components/figures/format';
import { getAlerts } from '@/lib/alerts/engine';
import { resolveRange } from '@/lib/collection-reports/compare';
import { getCollectionCentres } from '@/lib/collection-reports/dashboard';
import { getPackages } from '@/lib/packages/dashboard';
import { Unavailable } from './insight-cards';

/** This month so far, whatever dates the cards below show. Two cards use the packages, so they are read once. */
const packagesThisMonth = cache(() =>
  getPackages(resolveRange(null, null)!).catch((e) => {
    console.error('[overview] packages', e);
    return null;
  })
);

type Figure = { label: string; value: string; exact?: string; now?: number; before?: number | null };

function Summary({ title, href, figures, children, days }: { title: string; href: string; figures: Figure[]; children?: React.ReactNode; days: { missing: number } }) {
  return (
    <ModuleCard title={title} description={`From Altrumo, this month so far${days.missing ? ' (some days are not in yet)' : ''}`} className="h-full">
      <dl className="grid grid-cols-[auto_auto_auto] justify-between gap-3">
        {figures.map(({ label, value, exact, now = 0, before }) => (
          <div key={label} className="min-w-0">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd title={exact} className="whitespace-nowrap text-lg font-semibold tabular-nums">
              {value}
            </dd>
            {before != null && (now > 0 || before > 0) && (
              <dd>
                <ChangePill value={before > 0 ? (now - before) / before : null} />
              </dd>
            )}
          </div>
        ))}
      </dl>
      <p className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{children}</span>
        <Link href={href} className="font-medium text-primary">
          See all
        </Link>
      </p>
    </ModuleCard>
  );
}

export async function CollectionCentresModule() {
  const [data, alerts] = await Promise.all([
    getCollectionCentres(resolveRange(null, null)!).catch((e) => {
      console.error('[overview] collection centres', e);
      return null;
    }),
    getAlerts('wellness').catch(() => null)
  ]);
  if (!data) return <Unavailable title="Collection centres" message="Could not load the collection centres." />;
  const { totals } = data;
  const previous = data.missingDays === 0 ? data.previous : null;
  const open = alerts?.alerts.filter((a) => a.status === 'open' && a.level !== 'long').length ?? 0;
  return (
    <Summary
      title="Collection centres"
      href="/collection-centres"
      days={{ missing: data.missingDays }}
      figures={[
        { label: 'Net total', value: rsShort(totals.net), exact: rs(totals.net), now: totals.net, before: previous?.net },
        { label: 'Count', value: count(totals.count), now: totals.count, before: previous?.count },
        { label: 'Active centres', value: count(totals.centres), now: totals.centres, before: previous?.centres }
      ]}
    >
      {open > 0 && <span className="font-medium text-destructive">{count(open)} {open === 1 ? 'alert needs' : 'alerts need'} action</span>}
    </Summary>
  );
}

export async function WellnessModule() {
  const data = await packagesThisMonth();
  if (!data) return <Unavailable title="Wellness" message="Could not load the packages." />;
  const { packages } = data;
  const sum = (of: (p: (typeof packages)[number]) => number) => packages.reduce((t, p) => t + of(p), 0);
  const compared = data.comparable && data.missingDays === 0;
  const [income, sold] = [sum((p) => p.income), sum((p) => p.sold)];
  return (
    <Summary
      title="Wellness"
      href="/wellness"
      days={{ missing: data.missingDays }}
      figures={[
        { label: 'Income', value: rsShort(income), exact: rs(income), now: income, before: compared ? sum((p) => p.previousIncome) : null },
        { label: 'Packages sold', value: count(sold), now: sold, before: compared ? sum((p) => p.previousSold) : null },
        { label: 'Average price', value: sold ? rs(income / sold) : '—' }
      ]}
    >
      {count(packages.filter((p) => p.sold > 0).length)} different packages
    </Summary>
  );
}

/** The best sellers show at once; the rest open below. */
const FOCUS_SHOWN = 6;

/** Starred packages this month. Ayu Studio shows the same card. */
export async function FocusPackagesModule() {
  const data = await packagesThisMonth();
  if (!data) return null; // the Wellness card says so
  const packages = data.packages.filter((p) => p.focus);
  if (!packages.length) return null;
  const compared = data.comparable && data.missingDays === 0;
  const grid = (list: typeof packages) => (
    <ul className="grid grid-cols-2 gap-2 sm:gap-3 xl:grid-cols-3">
      {list.map((p) => (
        <li key={p.name} className="min-w-0 rounded-xl border border-amber-300 bg-amber-50/60 px-3 py-2 sm:px-4 sm:py-3">
          <p className="flex items-start gap-1.5 text-sm font-medium" title={p.name}>
            <Star className="mt-0.5 h-4 w-4 shrink-0 fill-amber-400 text-amber-500" aria-hidden />
            <span className="line-clamp-2 sm:line-clamp-1">{p.name}</span>
          </p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-xl font-semibold tabular-nums sm:text-2xl">{count(p.sold)}</span>
            <span className="text-sm text-muted-foreground">sold</span>
            {compared && (p.sold > 0 || p.previousSold > 0) && <ChangePill value={p.previousSold > 0 ? (p.sold - p.previousSold) / p.previousSold : null} />}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {rs(p.income)}
            {compared && <span className="hidden sm:inline"> · {count(p.previousSold)} sold in the {count(data.range.days)} days before</span>}
          </p>
        </li>
      ))}
    </ul>
  );
  return (
    <ModuleCard title="Focus packages" description={`Packages we are trying to sell, this month so far${data.missingDays ? ' (some days are not in yet)' : ''}`}>
      {grid(packages.slice(0, FOCUS_SHOWN))}
      {packages.length > FOCUS_SHOWN && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-medium text-primary">
            {count(packages.length - FOCUS_SHOWN)} more, {count(packages.filter((p) => p.sold === 0).length)} of all {count(packages.length)} not sold this month
          </summary>
          <div className="mt-3">{grid(packages.slice(FOCUS_SHOWN))}</div>
        </details>
      )}
    </ModuleCard>
  );
}
