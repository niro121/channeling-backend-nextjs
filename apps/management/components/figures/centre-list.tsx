'use client';

import { Fragment, useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import type { CenterRow, CollectionCentresData } from '@/types/collection-centres';
import { bucketLabel, CentreChart } from './centre-chart';
import { ChangePill, count, ModuleCard, pct, rs, rsShort } from './format';
import { SouthMap, townsOf } from './south-map';
import { TOP, TopCentres } from './top-centres';
import { Card, Choice, cn, Input, PHONE_ROWS, ShowAll, SortSelect } from './ui';
import { usePhone } from './use-phone';

const RANKINGS = [
  { key: 'net', label: 'Net total', format: rs },
  { key: 'hospitalFee', label: 'Hospital fee', format: rs },
  { key: 'centerFee', label: 'Centre income', format: rs },
  { key: 'count', label: 'Count', format: count }
] as const;
type Ranking = (typeof RANKINGS)[number];

/** The centre's percentage. Not taken from the net total, which can also hold a staff amount. */
export const share = (c: { hospitalFee: number; centerFee: number }) => (c.hospitalFee + c.centerFee > 0 ? c.centerFee / (c.hospitalFee + c.centerFee) : null);

/** The Collection centres tab: best performers, where they are, and every centre. */
export function CentreList({ data }: { data: CollectionCentresData }) {
  const [by, setBy] = useState<Ranking>(RANKINGS[0]);
  const [picked, setTown] = useState<string | null>(null);
  const active = useMemo(() => data.centres.filter((c) => c.count > 0), [data]);
  const towns = useMemo(() => townsOf(active, by.key), [active, by]);
  // A town can disappear when the dates change.
  const town = towns.some((t) => t.name === picked) ? picked : null;
  const centres = town ? data.centres.filter((c) => c.place?.name === town) : data.centres;
  const best = active
    .filter((c) => !town || c.place?.name === town)
    .sort((a, b) => b[by.key] - a[by.key])
    .slice(0, TOP);
  const total = active.reduce((t, c) => t + c[by.key], 0);
  const top = best[0]?.[by.key] ?? 0;
  const unplaced = active.filter((c) => !c.place).length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Choice label="Rank by" options={RANKINGS} value={by} onChange={setBy} />
        {town && (
          <button
            type="button"
            className="flex items-center gap-1.5 rounded-full border border-primary px-3 py-1 text-sm text-primary outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => setTown(null)}
          >
            {town}
            <X className="h-3.5 w-3.5" aria-label="Show all towns" />
          </button>
        )}
      </div>
      <TopCentres data={data} by={by.key} label={by.label} format={by.key === 'count' ? count : rsShort} />
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[1.35fr_1fr]">
        <ModuleCard title={town ? `Best performing in ${town}` : 'Best performing centres'} description={`Top ${best.length} of ${count(town ? centres.filter((c) => c.count > 0).length : active.length)} active, with each one’s share of ${by.label.toLowerCase()}`}>
          <ol className="flex flex-col gap-1">
            {best.map((c, i) => (
              <li
                key={c.code}
                title={`${c.name}\n${c.place?.name ?? 'No location'} · count ${count(c.count)} · centre earns ${rs(c.centerFee)} (${pct(share(c))})`}
                className="relative flex min-h-8 items-center gap-2 py-1 sm:gap-3 overflow-hidden rounded-md px-2 text-sm"
              >
                <span className="absolute inset-y-0 left-0 rounded-md bg-primary/10" style={{ width: `${top > 0 ? (c[by.key] / top) * 100 : 0}%` }} aria-hidden />
                <span className="relative w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                <span className="relative min-w-0 flex-1 truncate font-medium">
                  {c.name}
                  <span className="block text-xs font-normal tabular-nums text-muted-foreground sm:hidden">{by.format(c[by.key])}</span>
                </span>
                <span className="relative hidden shrink-0 tabular-nums sm:inline">{by.format(c[by.key])}</span>
                <span className="relative w-12 shrink-0 text-right font-semibold tabular-nums">{pct(total > 0 ? c[by.key] / total : null, 1)}</span>
                {data.comparable && data.missingDays === 0 && (
                  <span className="relative flex w-12 shrink-0 justify-end">
                    <ChangePill value={c.change} />
                  </span>
                )}
              </li>
            ))}
          </ol>
          {!best.length && <p className="text-sm text-muted-foreground">No figures for these dates.</p>}
        </ModuleCard>
        <ModuleCard title="Where they are" description={`${by.label} by town`}>
          <p className="-mt-2 mb-3 text-xs text-muted-foreground">Choose a town to see only its centres.</p>
          <SouthMap towns={towns} format={by.format} label={by.label} selected={town} onSelect={(name) => setTown(name === town ? null : name)} />
          <p className="mt-3 text-xs text-muted-foreground">
            Placed by the town in the centre’s name, not its exact address.
            {unplaced > 0 && ` ${count(unplaced)} ${unplaced === 1 ? 'has' : 'have'} no certain location and ${unplaced === 1 ? 'is' : 'are'} not shown.`} Map data © OpenStreetMap contributors, GeoNames.
          </p>
        </ModuleCard>
      </div>
      <CentreTable data={data} centres={centres} town={town} />
    </>
  );
}

const COLUMNS = [
  { key: 'name', label: 'Centre' },
  { key: 'place', label: 'Location' },
  { key: 'count', label: 'Count' },
  { key: 'hospitalFee', label: 'Hospital fee' },
  { key: 'centerFee', label: 'Centre income' },
  { key: 'share', label: 'Centre gets' },
  { key: 'net', label: 'Net total' },
  { key: 'change', label: 'Change' }
] as const;
type Key = (typeof COLUMNS)[number]['key'];
const TEXT = new Set<Key>(['name', 'place']);

function CentreTable({ data, centres, town }: { data: CollectionCentresData; centres: CenterRow[]; town: string | null }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: Key; down: boolean }>({ key: 'net', down: true });
  const [open, setOpen] = useState<string | null>(null);
  const phone = usePhone();
  const [all, setAll] = useState(false);
  const columns = COLUMNS.filter((c) => c.key !== 'change' || data.comparable);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const by = (a: CenterRow, b: CenterRow) => {
      if (sort.key === 'name') return a.name.localeCompare(b.name);
      if (sort.key === 'place') return (a.place?.name ?? '~').localeCompare(b.place?.name ?? '~') || a.name.localeCompare(b.name);
      if (sort.key === 'share') return (share(a) ?? -1) - (share(b) ?? -1);
      return (a[sort.key] ?? -Infinity) - (b[sort.key] ?? -Infinity) || 0;
    };
    const found = centres.filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || c.place?.name.toLowerCase().includes(q));
    return found.sort((a, b) => (sort.down ? by(b, a) : by(a, b)));
  }, [centres, search, sort]);

  return (
    <Card className="min-w-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 pb-3 sm:p-6 sm:pb-3">
        <h3 className="font-semibold tracking-tight">
          All centres <span className="font-normal text-muted-foreground">({count(rows.length)})</span>
        </h3>
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search centres</span>
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input className="h-10 pl-9 sm:h-9" placeholder="Search name, code or town" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>
      {phone && (
        <>
          <div className="px-4 pb-3">
            <SortSelect columns={columns} sort={sort} onSort={(key) => setSort({ key, down: !TEXT.has(key) })} />
          </div>
          <ul className="divide-y border-t">
            {(all ? rows : rows.slice(0, PHONE_ROWS)).map((c) => (
              <li key={c.code}>
                <button type="button" aria-expanded={open === c.code} className="w-full px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" onClick={() => setOpen((o) => (o === c.code ? null : c.code))}>
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 text-sm font-medium">{c.name}</span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{rs(c.net)}</span>
                  </span>
                  <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                    <span className="min-w-0 truncate">
                      {c.place?.name ?? 'No location'} · count {count(c.count)}
                    </span>
                    {data.comparable && <ChangePill value={c.change} />}
                  </span>
                </button>
                {open === c.code && (
                  <div className="bg-secondary/40 px-4 py-3">
                    <dl className="mb-3 grid grid-cols-2 gap-2 text-sm">
                      {[
                        ['Hospital fee', rs(c.hospitalFee)],
                        ['Centre income', rs(c.centerFee)],
                        ['Centre gets', pct(share(c), 1).replace('.0%', '%')],
                        ['Code', c.code]
                      ].map(([label, value]) => (
                        <div key={label}>
                          <dt className="text-xs text-muted-foreground">{label}</dt>
                          <dd className="font-medium tabular-nums">{value}</dd>
                        </div>
                      ))}
                    </dl>
                    <Details data={data} c={c} />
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
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={sort.key === c.key ? (sort.down ? 'descending' : 'ascending') : undefined}
                    className={cn('px-4 py-2 font-medium first:pl-6 last:pr-6', TEXT.has(c.key) ? 'text-left' : 'text-right')}
                  >
                    <button
                      type="button"
                      className={cn('inline-flex items-center gap-1 rounded outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', sort.key === c.key && 'text-foreground')}
                      onClick={() => setSort((s) => ({ key: c.key, down: s.key === c.key ? !s.down : !TEXT.has(c.key) }))}
                    >
                      {c.label}
                      {sort.key === c.key && (sort.down ? <ChevronDown className="h-3 w-3" aria-hidden /> : <ChevronUp className="h-3 w-3" aria-hidden />)}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <Fragment key={c.code}>
                  <tr className="cursor-pointer border-b hover:bg-secondary/60" onClick={() => setOpen((o) => (o === c.code ? null : c.code))}>
                    <td className="py-2.5 pl-6 pr-4">
                      <button type="button" aria-expanded={open === c.code} className="rounded text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        {c.name}
                      </button>
                      <span className="block text-xs text-muted-foreground">
                        {c.code}
                        {data.centresListed && !c.listed && ' · not set up in the management app'}
                      </span>
                    </td>
                    <td className="px-4 text-muted-foreground">{c.place?.name ?? '—'}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{count(c.count)}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{rs(c.hospitalFee)}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{rs(c.centerFee)}</td>
                    <td className="px-4 whitespace-nowrap text-right tabular-nums">{pct(share(c), 1).replace('.0%', '%')}</td>
                    <td className="px-4 whitespace-nowrap text-right font-medium tabular-nums last:pr-6">{rs(c.net)}</td>
                    {data.comparable && (
                      <td className="py-2.5 pl-4 pr-6 text-right">
                        <ChangePill value={c.change} />
                      </td>
                    )}
                  </tr>
                  {open === c.code && (
                    <tr className="border-b bg-secondary/40">
                      <td colSpan={columns.length} className="px-6 py-4">
                        <Details data={data} c={c} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {!rows.length && <p className="p-6 text-center text-sm text-muted-foreground">{search ? 'No centre matches that.' : 'No figures for these dates.'}</p>}
      </div>
    </Card>
  );
}

/** One centre over the chosen dates. */
function Details({ data, c }: { data: CollectionCentresData; c: CenterRow }) {
  return (
    <>
      <p className="mb-2 text-xs text-muted-foreground">
        {pct(data.totals.net > 0 ? c.net / data.totals.net : null, 1)} of the net total · last figures on {bucketLabel(c.lastDay)}
      </p>
      <CentreChart height={140} label={`Net total over time, ${c.name}`} points={data.series.map((s, i) => ({ bucket: s.bucket, net: c.trend[i], missing: s.net === null }))} />
    </>
  );
}
