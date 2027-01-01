'use client';

import { Fragment, useMemo, useState } from 'react';
import { Banknote, Boxes, ChevronDown, ChevronUp, FlaskConical, Package, Receipt, Search, Star, Tag, type LucideIcon } from 'lucide-react';
import type { TrendPoint } from '@/types/collection-centres';
import type { PackageRow, PackagesData } from '@/types/packages';
import { setPackageFocusAction } from '@/app/actions/packages.actions';
import { CentreChart } from './centre-chart';
import { DateRangeBar } from './date-range-bar';
import { ChangePill, count, pct, rs, rsShort } from './format';
import { Audit, lastRead, Warnings } from './report-state';
import { canCompare, TrendCard } from './trend-chart';
import { Figure } from './centre-totals';
import { Card, Choice, cn, Input, Notice, PHONE_ROWS, ShowAll, SortSelect } from './ui';
import { useDates } from './use-dates';
import { usePhone } from './use-phone';

type Kind = (typeof KINDS)[number];
type Buyer = (typeof BUYERS)[number];
const KINDS = [
  { id: 'all', label: 'All packages', fits: () => true },
  { id: 'focus', label: 'Focus', fits: (p: PackageRow) => p.focus },
  { id: 'wellness', label: 'Wellness', fits: (p: PackageRow) => p.wellness },
  { id: 'other', label: 'Not wellness', fits: (p: PackageRow) => !p.wellness }
] as const;
const BUYERS = [
  { id: 'all', label: 'All buyers', fits: () => true },
  { id: 'company', label: 'Companies', fits: (p: PackageRow) => p.buyer === 'company' },
  { id: 'public', label: 'Public', fits: (p: PackageRow) => p.buyer === 'public' }
] as const;
/** How much cheaper than its services at normal prices; negative when dearer, null when nothing was sold. */
export const discount = (p: { income: number; listValue: number }) => (p.listValue > 0 ? 1 - p.income / p.listValue : null);
const change = (now: number, before: number) => (before > 0 ? (now - before) / before : null);
const sum = (list: PackageRow[], of: (p: PackageRow) => number) => list.reduce((t, p) => t + of(p), 0);

export function packageTotals(list: PackageRow[]) {
  const total = { sold: sum(list, (p) => p.sold), credit: sum(list, (p) => p.credit), income: sum(list, (p) => p.income), listValue: sum(list, (p) => p.listValue) };
  const previous = { sold: sum(list, (p) => p.previousSold), income: sum(list, (p) => p.previousIncome), listValue: sum(list, (p) => p.previousListValue) };
  return { ...total, previous, active: list.filter((p) => p.sold > 0).length };
}

/** The chosen packages added up per day or month, in the shape the line chart draws. */
export function packageTrend(data: Pick<PackagesData, 'series'>, list: PackageRow[], by: 'income' | 'sold'): TrendPoint[] {
  const before = by === 'income' ? 'previousIncome' : 'previousSold';
  return data.series.map((s, i) => ({
    bucket: s.bucket,
    net: s.read ? sum(list, (p) => p.trend[by][i]) : null,
    centres: null,
    previousBucket: s.previousBucket,
    previous: s.previousRead ? sum(list, (p) => p.trend[before][i]) : null,
    previousCentres: null,
    soFar: s.soFar
  }));
}

/** The Wellness page: every package, how many are sold, what they bring, and how each one does. */
export function WellnessView({ data: loaded }: { data: PackagesData }) {
  const { loading, change: setDates, refresh } = useDates();
  const [kind, setKind] = useState<Kind>(KINDS[0]);
  const [buyer, setBuyer] = useState<Buyer>(BUYERS[0]);
  const [wantCompare, setCompare] = useState(false);
  /** Stars changed here, shown before the server has saved them */
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [starError, setStarError] = useState<string | null>(null);
  const data = useMemo(() => ({ ...loaded, packages: loaded.packages.map((p) => (p.id && p.id in stars ? { ...p, focus: stars[p.id] } : p)) }), [loaded, stars]);

  const star = async (p: PackageRow) => {
    const { id } = p;
    if (!id) return;
    setStarError(null);
    setStars((s) => ({ ...s, [id]: !p.focus }));
    const saved = await setPackageFocusAction(id, !p.focus).catch(() => ({ success: false as const, message: 'Could not save the star.' }));
    if (saved.success) return;
    setStars((s) => ({ ...s, [id]: p.focus }));
    setStarError(`${p.name}: ${saved.message}`);
  };

  const list = data.packages.filter((p) => kind.fits(p) && buyer.fits(p));
  const trend = { range: data.range, monthly: data.monthly, series: packageTrend(data, list, 'income') };
  const comparing = wantCompare && canCompare(trend);
  const compared = data.comparable && data.missingDays === 0;
  return (
    <div className={cn('mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-4 transition-opacity', loading && 'opacity-60')} aria-busy={loading}>
      <DateRangeBar range={data.range} note={lastRead(data)} compared={compared} highlight={comparing} loading={loading} onChange={setDates} onRefresh={refresh} />
      <Warnings data={data} />
      {data.lastReadAt === null ? (
        <Notice>No packages have been read from Altrumo yet.</Notice>
      ) : data.missingDays === data.range.days ? (
        <Notice>{data.range.days === 1 ? 'This day hasn’t' : 'These days haven’t'} been read from Altrumo yet.</Notice>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Choice label="Kind of package" options={KINDS} value={kind} onChange={(k) => setKind(k)} />
            <Choice label="Who buys it" options={BUYERS} value={buyer} onChange={(b) => setBuyer(b)} />
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <FlaskConical className="h-3.5 w-3.5 text-primary" aria-hidden />
              Wellness: has at least one lab test
            </p>
          </div>
          <Totals list={list} compared={compared} />
          {data.series.length > 1 && (
            <TrendCard data={trend} measure="Income" also={{ measure: 'Packages sold', format: count, series: packageTrend(data, list, 'sold') }} compare={comparing} onCompare={setCompare} />
          )}
          <PackageTable data={data} list={list} compared={compared} focusOnly={kind.id === 'focus'} onStar={data.canEdit ? star : undefined} starError={starError} />
          <Audit data={data} of="package" />
        </>
      )}
    </div>
  );
}

function Totals({ list, compared }: { list: PackageRow[]; compared: boolean }) {
  const t = packageTotals(list);
  const off = discount(t);
  const pill = (now: number, before: number) => compared && (now > 0 || before > 0) && <ChangePill value={change(now, before)} />;
  const average = (x: { income: number; sold: number }) => (x.sold > 0 ? x.income / x.sold : 0);
  const figures: { icon: LucideIcon; label: string; value: string; exact?: string; hint: React.ReactNode; large?: boolean }[] = [
    { icon: Banknote, label: 'Income', value: rsShort(t.income), exact: rs(t.income), hint: pill(t.income, t.previous.income), large: true },
    { icon: Package, label: 'Packages sold', value: count(t.sold), hint: <>{t.credit > 0 && `${count(t.credit)} on credit`} {pill(t.sold, t.previous.sold)}</> },
    { icon: Receipt, label: 'Average price', value: t.sold ? rs(average(t)) : '—', hint: pill(average(t), average(t.previous)) },
    { icon: Tag, label: off !== null && off < 0 ? 'Above normal prices' : 'Discount', value: rsShort(Math.abs(t.listValue - t.income)), exact: rs(Math.abs(t.listValue - t.income)), hint: off !== null && `${pct(Math.abs(off), 1)} of ${rsShort(t.listValue)}` },
    { icon: Boxes, label: 'Different packages', value: count(t.active), hint: `sold, of ${count(list.length)}` }
  ];
  return (
    <Card className="grid grid-cols-2 gap-x-3 gap-y-4 px-4 py-4 sm:grid-cols-3 sm:gap-x-5 sm:px-5 xl:grid-cols-[repeat(5,auto)] xl:justify-between">
      {figures.map((f) => (
        <Figure key={f.label} {...f} />
      ))}
    </Card>
  );
}

const COLUMNS = [
  { key: 'name', label: 'Package' },
  { key: 'group', label: 'Group' },
  { key: 'sold', label: 'Sold' },
  { key: 'income', label: 'Income' },
  { key: 'share', label: 'Share' },
  { key: 'price', label: 'Average price' },
  { key: 'discount', label: 'Discount' },
  { key: 'change', label: 'Income change' }
] as const;
type Key = (typeof COLUMNS)[number]['key'];

const groupName = (p: PackageRow) => (p.buyer === 'company' ? 'Company' : p.buyer === 'public' ? 'Public' : 'Not set');
const isText = (key: Key) => key === 'name' || key === 'group';

const value = (p: PackageRow, key: Exclude<Key, 'name' | 'group'>): number => {
  if (key === 'share') return p.income;
  if (key === 'price') return p.sold ? p.income / p.sold : -1;
  if (key === 'discount') return discount(p) ?? -Infinity;
  if (key === 'change') return p.previousIncome > 0 ? p.income / p.previousIncome : p.income > 0 ? Infinity : -1;
  return p[key];
};

function PackageTable({ data, list, compared, focusOnly, onStar, starError }: { data: PackagesData; list: PackageRow[]; compared: boolean; focusOnly: boolean; onStar?: (p: PackageRow) => void; starError: string | null }) {
  const [search, setSearch] = useState('');
  const [wantSold, setSoldOnly] = useState(true);
  const soldOnly = wantSold && !focusOnly; // a focus package that isn't selling is the one to see
  const [sort, setSort] = useState<{ key: Key; down: boolean }>({ key: 'income', down: true });
  const [open, setOpen] = useState<string | null>(null);
  const phone = usePhone();
  const [all, setAll] = useState(false);
  const columns = COLUMNS.filter((c) => c.key !== 'change' || compared);
  const total = sum(list, (p) => p.income);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    // Equal amounts keep the server's order; subtracting two infinities would not.
    const by = (a: PackageRow, b: PackageRow) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name);
      if (sort.key === 'group') return groupName(a).localeCompare(groupName(b));
      const [x, y] = [value(a, sort.key), value(b, sort.key)];
      return x === y ? 0 : x < y ? -1 : 1;
    };
    return list
      .filter((p) => (!soldOnly || p.sold > 0) && (!q || p.name.toLowerCase().includes(q) || p.services.some((s) => s.name.toLowerCase().includes(q))))
      .sort((a, b) => (sort.down ? by(b, a) : by(a, b)));
  }, [list, search, soldOnly, sort]);
  const noneStarred = !data.packages.some((p) => p.focus) && focusOnly;

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 p-4 pb-3 sm:p-6 sm:pb-3">
        <h3 className="mr-auto font-semibold tracking-tight">
          Each package <span className="font-normal text-muted-foreground">({count(rows.length)})</span>
        </h3>
        {!focusOnly && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={wantSold} onChange={(e) => setSoldOnly(e.target.checked)} className="h-4 w-4 cursor-pointer accent-[hsl(var(--primary))]" />
            Only packages sold
          </label>
        )}
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search packages</span>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="h-10 pl-9 sm:h-9" placeholder="Search package or test" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      {starError && (
        <p role="alert" className="px-6 pb-3 text-sm text-destructive">
          {starError}
        </p>
      )}
      {phone && (
        <>
          <div className="px-4 pb-3">
            <SortSelect columns={columns} sort={sort} onSort={(key) => setSort({ key, down: !isText(key) })} />
          </div>
          <ul className="divide-y border-t">
            {(all ? rows : rows.slice(0, PHONE_ROWS)).map((p) => (
              <li key={p.name} className={cn(p.sold === 0 && 'text-muted-foreground')}>
                <div className="flex items-start py-2 pl-3 pr-4">
                  <StarMark p={p} onStar={onStar} />
                  <button type="button" aria-expanded={open === p.name} className="min-w-0 flex-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => setOpen((o) => (o === p.name ? null : p.name))}>
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 text-sm font-medium">{p.name}</span>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">{rs(p.income)}</span>
                    </span>
                    <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                      <span className="min-w-0 truncate">
                        {count(p.sold)} sold · {groupName(p)} · {p.wellness ? 'Wellness' : 'Not wellness'}
                      </span>
                      {compared && (p.income > 0 || p.previousIncome > 0) && <ChangePill value={change(p.income, p.previousIncome)} />}
                    </span>
                  </button>
                </div>
                {open === p.name && (
                  <div className="bg-secondary/40 px-4 py-3">
                    <dl className="mb-3 grid grid-cols-3 gap-2 text-sm">
                      {[
                        ['Average price', p.sold ? rs(p.income / p.sold) : '—'],
                        ['Discount', discountText(p)],
                        ['Share', p.sold && total > 0 ? pct(p.income / total, 1) : '—']
                      ].map(([label, text]) => (
                        <div key={label}>
                          <dt className="text-xs text-muted-foreground">{label}</dt>
                          <dd className="font-medium tabular-nums">{text}</dd>
                        </div>
                      ))}
                    </dl>
                    <Details data={data} p={p} compared={compared} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {!all && rows.length > PHONE_ROWS && <ShowAll rows={rows.length} onClick={() => setAll(true)} />}
        </>
      )}
      <div className="overflow-x-auto">
        {!phone && (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y bg-secondary text-xs text-muted-foreground">
                {columns.map((c) => (
                  <th key={c.key} scope="col" aria-sort={sort.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined} className={cn('whitespace-nowrap px-4 py-2 font-medium first:pl-6 last:pr-6', isText(c.key) ? 'text-left' : 'text-right')}>
                    <button
                      type="button"
                      className={cn('inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', sort.key === c.key && 'text-foreground')}
                      onClick={() => setSort((s) => ({ key: c.key, down: s.key === c.key ? !s.down : !isText(c.key) }))}
                    >
                      {c.label}
                      {sort.key === c.key && (sort.down ? <ChevronDown className="h-3 w-3" aria-hidden /> : <ChevronUp className="h-3 w-3" aria-hidden />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <Fragment key={p.name}>
                  <tr className={cn('cursor-pointer border-b hover:bg-secondary/60', p.sold === 0 && 'text-muted-foreground')} onClick={() => setOpen((o) => (o === p.name ? null : p.name))}>
                    <td className="py-2.5 pl-6 pr-4">
                      <div className="flex items-start">
                        <StarMark p={p} onStar={onStar} />
                        <button type="button" aria-expanded={open === p.name} className="rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          {p.name}
                        </button>
                      </div>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        {p.wellness && <FlaskConical className="h-3 w-3 text-primary" aria-hidden />}
                        {[p.wellness ? 'Wellness' : 'Not wellness', !p.listed && 'no longer in Altrumo’s list'].filter(Boolean).join(' · ')}
                      </span>
                    </td>
                    <td className="px-4 whitespace-nowrap">{groupName(p)}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{count(p.sold)}</td>
                    <td className="px-4 whitespace-nowrap text-right font-medium tabular-nums">{rs(p.income)}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{p.sold && total > 0 ? pct(p.income / total, 1) : '—'}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{p.sold ? rs(p.income / p.sold) : '—'}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums last:pr-6">{discountText(p)}</td>
                    {compared && <td className="py-2.5 pl-4 pr-6 text-right">{p.income > 0 || p.previousIncome > 0 ? <ChangePill value={change(p.income, p.previousIncome)} /> : '—'}</td>}
                  </tr>
                  {open === p.name && (
                    <tr className="border-b bg-secondary/40">
                      <td colSpan={columns.length} className="px-6 py-4">
                        <Details data={data} p={p} compared={compared} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{search ? `No package matches that.${soldOnly ? ' Untick “Only packages sold” to look in all of them.' : ''}` : noneStarred ? 'No packages are starred yet. Tap the star beside a package’s name.' : 'No packages here for these dates.'}</p>}
      </div>
    </Card>
  );
}

/** A button for people who may edit packages; for others, only the star itself. */
function StarMark({ p, onStar }: { p: PackageRow; onStar?: (p: PackageRow) => void }) {
  const icon = <Star className={cn('h-4 w-4', p.focus ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')} aria-hidden />;
  if (!onStar || !p.id) return p.focus ? <span className="mr-1.5 mt-0.5 shrink-0" role="img" aria-label="Focus package">{icon}</span> : null;
  return (
    <button
      type="button"
      aria-pressed={p.focus}
      aria-label={`Focus on ${p.name}`}
      title={p.focus ? 'Remove the star' : 'Star as a focus package'}
      className="-ml-1 md:-mb-1 md:-mt-0.5 shrink-0 rounded p-2.5 md:mr-0.5 outline-none hover:bg-amber-100 md:p-1 focus-visible:ring-2 focus-visible:ring-ring"
      onClick={(e) => {
        e.stopPropagation(); // the row opens the details
        onStar(p);
      }}
    >
      {icon}
    </button>
  );
}

function discountText(p: PackageRow) {
  const off = discount(p);
  if (off === null) return '—';
  if (p.income === 0) return 'Free';
  return off < -0.0005 ? `${pct(-off, 1)} dearer` : pct(Math.abs(off), 1);
}

/** One package's sales over time, and what is in it. */
function Details({ data, p, compared }: { data: PackagesData; p: PackageRow; compared: boolean }) {
  const facts = [
    p.sold > 0 && `${count(p.sold - p.credit)} paid directly, ${count(p.credit)} on credit`,
    compared && `${count(p.previousSold)} sold in the previous period`,
    p.cancelled > 0 && `${count(p.cancelled)} cancelled`,
    p.sold > 0 && `services at normal prices ${rs(p.listValue)}`
  ].filter(Boolean);
  return (
    <div className="flex flex-col gap-4">
      {facts.length > 0 && <p className="text-xs text-muted-foreground">{facts.join(' · ')}</p>}
      {p.income > 0 && data.series.length > 1 && (
        <CentreChart height={140} measure="Income" label={`Income over time, ${p.name}`} points={data.series.map((s, i) => ({ bucket: s.bucket, net: p.trend.income[i], missing: !s.read }))} />
      )}
      <div>
        <h4 className="mb-1.5 text-xs font-medium">
          {p.sold > 0 ? 'What was sold in it' : 'What Altrumo lists in it'} <span className="font-normal text-muted-foreground">({count(p.services.filter((s) => s.lab).length)} lab tests, {count(p.services.filter((s) => !s.lab).length)} other)</span>
        </h4>
        <ul className="grid gap-x-8 gap-y-1 text-xs sm:grid-cols-2">
          {p.services.map((s) => (
            <li key={s.code} className="flex items-center gap-1.5">
              <FlaskConical className={cn('h-3 w-3 shrink-0 text-primary', !s.lab && 'invisible')} aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {s.name || s.code}
                {s.lab && <span className="sr-only"> (lab test)</span>}
              </span>
              {s.count > 0 && (
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {count(s.count)} · {rs(s.amount)}
                </span>
              )}
            </li>
          ))}
        </ul>
        {!p.services.length && <p className="text-xs text-muted-foreground">Nothing listed.</p>}
      </div>
    </div>
  );
}

