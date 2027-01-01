'use client';

import React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow, useToast } from '@archmage/ui';
import { FileSpreadsheet, Loader2, Printer, SearchIcon } from 'lucide-react';
import { ReportEmptyStateCard } from '@/components/common/report-empty-state';
import { ReportGenerationDetailsCard } from '@/components/common/report-generation-details';
import { ReportPrintLayout, type ReportPrintSummaryItem } from '@/components/common/report-print/report-print-layout';
import { toCsv, type CsvValue } from '@/lib/csv';
import { cn } from '@/lib/utils';

/** The layout of channeling's report template: header with Print and CSV, filters with Search, generation details, table with totals. */

export type FilterValues = Record<string, string | undefined>;
export type ReportColumnMeta = { headerClassName?: string; cellClassName?: string };

export type ReportTemplateProps<T> = {
  title: string;
  description: string;
  generatedBy: string;
  /** The file is named <exportFileName>-YYYY-MM-DD.csv */
  exportFileName: string;
  initialFilterValues: FilterValues;
  filterContent: (props: { values: FilterValues; setValue: (key: string, value?: string) => void }) => React.ReactNode;
  /** The chosen filters in words, for the details card and the printed page */
  summaryItems: (values: FilterValues) => ReportPrintSummaryItem[];
  fetchData: (values: FilterValues) => Promise<{ success: boolean; data: T[]; message?: string; notice?: string }>;
  columns: (values: FilterValues) => ColumnDef<T>[];
  /** One cell per column, on screen and in the CSV */
  totals: (rows: T[], values: FilterValues) => CsvValue[];
  csv: (values: FilterValues) => { header: string; value: (row: T) => CsvValue }[];
  formatTotal: (value: CsvValue, index: number, values: FilterValues) => React.ReactNode;
  getRowId: (row: T) => string;
  initialEmptyMessage: string;
  emptyMessage: string;
};

type Run<T> = { values: FilterValues; rows: T[]; error?: string; notice?: string; generatedAt: string };

export function ReportTemplate<T>(props: ReportTemplateProps<T>) {
  const { title, description, generatedBy, exportFileName, fetchData } = props;
  const router = useRouter();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const { toast } = useToast();
  const [values, setValues] = React.useState<FilterValues>(() => ({ ...props.initialFilterValues, ...Object.fromEntries(new URLSearchParams(query)) }));
  const [run, setRun] = React.useState<Run<T> | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [round, setRound] = React.useState(0);
  const fetchRef = React.useRef(fetchData);
  fetchRef.current = fetchData;

  // The address holds the search, so it can be bookmarked and the back button works. Nothing is fetched before Search.
  React.useEffect(() => {
    if (!query) {
      setRun(null);
      setLoading(false);
      return;
    }
    let live = true;
    const wanted: FilterValues = Object.fromEntries(new URLSearchParams(query));
    setValues((v) => ({ ...v, ...wanted }));
    setLoading(true);
    void fetchRef
      .current(wanted)
      .catch(() => ({ success: false, data: [] as T[], message: 'Failed to fetch the report.', notice: undefined }))
      .then((res) => {
        if (!live) return;
        setRun({ values: wanted, rows: res.data, error: res.success ? undefined : (res.message ?? 'Failed to fetch the report.'), notice: res.notice, generatedAt: new Date().toLocaleString() });
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [query, round]);

  const search = () => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) if (value && value !== '__all__') params.set(key, value);
    if (params.toString() === query) setRound((n) => n + 1);
    else router.push(`${pathname}?${params}`);
  };

  const hasRows = Boolean(run?.rows.length) && !loading;
  const noData = () => toast({ variant: 'destructive', title: 'No data', description: 'Search first, then print or download.' });
  const print = () => (hasRows ? window.print() : noData());
  const download = () => {
    if (!run || !hasRows) return noData();
    const cols = props.csv(run.values);
    const text = toCsv([cols.map((c) => c.header), ...run.rows.map((r) => cols.map((c) => c.value(r))), props.totals(run.rows, run.values)]);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    const now = new Date();
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exportFileName}-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="container mx-auto space-y-4 py-3 print:max-w-none print:p-0">
      <Card className="print:border-0 print:shadow-none">
        <CardHeader className="print:hidden">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle>{title}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="cursor-pointer gap-2" onClick={print} disabled={loading}>
                <Printer size={16} />
                Print
              </Button>
              <Button variant="outline" size="sm" className="cursor-pointer gap-2" onClick={download} disabled={loading}>
                <FileSpreadsheet size={16} />
                CSV
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 print:p-0">
          <div className="flex flex-wrap items-end gap-4 rounded-md border p-4 print:hidden">
            {props.filterContent({ values, setValue: (key, value) => setValues((v) => ({ ...v, [key]: value })) })}
            <Button size="sm" variant="outline" className="h-10 shrink-0 gap-2 self-end" onClick={search} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchIcon className="h-4 w-4" />}
              Search
            </Button>
          </div>

          {run && !run.error && (
            <div className="print:hidden">
              <ReportGenerationDetailsCard
                items={[
                  { label: 'Report', value: title },
                  {
                    label: 'Filters',
                    value: props.summaryItems(run.values).map((i) => (
                      <div key={i.label}>
                        {i.label}: {i.value}
                      </div>
                    ))
                  },
                  { label: 'Generated by', value: generatedBy },
                  { label: 'Generated at', value: run.generatedAt }
                ]}
              />
            </div>
          )}

          {loading && !run ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
          ) : !run ? (
            <ReportEmptyStateCard description={props.initialEmptyMessage} />
          ) : run.error ? (
            <ReportEmptyStateCard title="Could not run the report" description={run.error} variant="error" />
          ) : (
            <div className={cn('space-y-4', loading && 'opacity-60')} aria-busy={loading}>
              {run.notice && <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">{run.notice}</p>}
              {run.rows.length ? (
                <ReportPrintLayout
                  reportName={title}
                  summaryItems={[...props.summaryItems(run.values), { label: 'Generated by', value: generatedBy }, { label: 'Records', value: run.rows.length.toLocaleString('en-US') }]}
                  generatedAt={run.generatedAt}
                  pageSize="A4 landscape"
                >
                  <ReportTable {...props} run={run} />
                </ReportPrintLayout>
              ) : (
                <ReportEmptyStateCard description={props.emptyMessage} />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function ReportTable<T>({ run, columns, totals, formatTotal, getRowId }: ReportTemplateProps<T> & { run: Run<T> }) {
  const cols = columns(run.values);
  const meta = (c: ColumnDef<T>) => (c.meta ?? {}) as ReportColumnMeta;
  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table className="text-[11px] [&_td]:border-r [&_td]:px-2 [&_td]:py-1.5 [&_th]:h-9 [&_th]:border-r [&_th]:px-2 [&_tr>*:last-child]:border-r-0">
        <TableHeader>
          <TableRow className="bg-muted/50">
            {cols.map((c) => (
              <TableHead key={c.id} className={cn('whitespace-nowrap font-semibold', meta(c).headerClassName)}>
                {c.header as string}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {run.rows.map((row, index) => (
            <TableRow key={getRowId(row)}>
              {cols.map((c) => (
                <TableCell key={c.id} className={meta(c).cellClassName}>
                  {typeof c.cell === 'function' ? c.cell({ row: { original: row, index } } as never) : null}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
        <TableFooter>
          <TableRow className="rpt-print-total bg-muted font-bold">
            {totals(run.rows, run.values).map((t, i) => (
              <TableCell key={cols[i].id} className={cn('font-bold', meta(cols[i]).cellClassName)}>
                {formatTotal(t, i, run.values)}
              </TableCell>
            ))}
          </TableRow>
        </TableFooter>
      </Table>
    </div>
  );
}
