'use client';

import { Combobox, DateRangePicker } from '@archmage/ui';
import { getPackageSalesReportData } from '@/app/actions/reports/package-sales.report.action';
import { ReportTemplate, type FilterValues } from '@/app/(dashboard)/report-template';
import type { PackageSalesFormat, PackageSalesReportRow } from '@/types/reports/package-sales';
import { packageSalesColumns, packageSalesCsv, packageSalesTotals, showTotal } from './columns';

const FORMATS = [
  { id: 'package', name: 'By package' },
  { id: 'day', name: 'Day totals' },
  { id: 'service', name: 'By service' }
];
const KINDS = [
  { id: '__all__', name: 'All kinds' },
  { id: 'true', name: 'Wellness' },
  { id: 'false', name: 'Not wellness' }
];
const BUYERS = [
  { id: '__all__', name: 'All buyers' },
  { id: 'company', name: 'Company' },
  { id: 'public', name: 'Public' },
  { id: 'none', name: 'Not set' }
];
const formatOf = (v: FilterValues): PackageSalesFormat => (v.format === 'day' || v.format === 'service' ? v.format : 'package');
const nameOf = (options: { id: string; name: string }[], id?: string) => options.find((o) => o.id === (id ?? '__all__'))?.name ?? id ?? '';

type Props = { currentUserName: string; packageNames: string[]; today: string; monthStart: string };

export default function PackageSalesReportContent({ currentUserName, packageNames, today, monthStart }: Props) {
  const packages = [{ id: '__all__', name: 'All packages' }, ...packageNames.map((name) => ({ id: name, name }))];
  const filters = [
    { key: 'packageName', label: 'Package', options: packages, width: 'w-[260px]' },
    { key: 'wellness', label: 'Kind', options: KINDS, width: 'w-[180px]' },
    { key: 'buyer', label: 'Buyer', options: BUYERS, width: 'w-[180px]' }
  ];
  return (
    <ReportTemplate<PackageSalesReportRow>
      title="Package Day Sales Report"
      description="Packages sold each day, as saved from Altrumo. Counts and amounts only, no patient details."
      generatedBy={currentUserName}
      exportFileName="package-sales"
      initialFilterValues={{ dateFrom: monthStart, dateTo: today, format: 'package' }}
      filterContent={({ values, setValue }) => (
        <>
          <div className="shrink-0">
            <p className="mb-2 text-sm font-semibold">Date range</p>
            <DateRangePicker
              from={values.dateFrom}
              to={values.dateTo}
              maxDate={today}
              onChange={({ from, to }) => {
                setValue('dateFrom', from);
                setValue('dateTo', to ?? from);
              }}
            />
          </div>
          {filters.map((f) => (
            <div key={f.key} className={f.width}>
              <p className="mb-2 text-sm font-semibold">{f.label}</p>
              <Combobox label={f.label} options={f.options} value={values[f.key] ?? '__all__'} defaultValue="__all__" triggerClassName="w-full" onChange={(v) => setValue(f.key, v)} />
            </div>
          ))}
          <div className="w-[160px]">
            <p className="mb-2 text-sm font-semibold">Format</p>
            <Combobox label="Format" options={FORMATS} value={formatOf(values)} defaultValue="package" triggerClassName="w-full" onChange={(v) => setValue('format', v)} />
          </div>
        </>
      )}
      summaryItems={(v) => [
        { label: 'Period', value: `${v.dateFrom ?? '—'} to ${v.dateTo ?? '—'}` },
        ...filters.map((f) => ({ label: f.label, value: nameOf(f.options, v[f.key]) })),
        { label: 'Format', value: nameOf(FORMATS, formatOf(v)) }
      ]}
      fetchData={(v) => getPackageSalesReportData({ dateFrom: v.dateFrom ?? '', dateTo: v.dateTo ?? '', packageName: v.packageName, wellness: v.wellness, buyer: v.buyer, format: formatOf(v) })}
      columns={(v) => packageSalesColumns(formatOf(v))}
      totals={(rows, v) => packageSalesTotals(rows, formatOf(v))}
      formatTotal={(value, i, v) => showTotal(formatOf(v), value, i)}
      csv={(v) => packageSalesCsv(formatOf(v))}
      getRowId={(r) => r.id}
      initialEmptyMessage="No package sales found. Select filters and click Search."
      emptyMessage="No package sales found for the selected filters."
    />
  );
}
