'use client';

import type { ColumnDef } from '@tanstack/react-table';
import type { CsvValue } from '@/lib/csv';
import type { PackageSalesFormat, PackageSalesReportRow as Row } from '@/types/reports/package-sales';

const BUYERS = { company: 'Company', public: 'Public' } as const;
export const amount = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const whole = (n: number) => n.toLocaleString('en-US');
const readAt = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Colombo', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

type Column = {
  id: string;
  header: string;
  /** Goes into the CSV */
  value: (r: Row) => CsvValue;
  /** Numbers are added up unless it makes no sense (different packages repeat from day to day) */
  kind?: 'count' | 'money' | 'count-no-total';
  className?: string;
};

const date: Column = { id: 'date', header: 'Date', value: (r) => r.date, className: 'whitespace-nowrap' };
const packageName: Column = { id: 'package', header: 'Package', value: (r) => r.packageName, className: 'min-w-48' };
const kind: Column = { id: 'kind', header: 'Kind', value: (r) => (r.wellness ? 'Wellness' : 'Not wellness'), className: 'whitespace-nowrap' };
const buyer: Column = { id: 'buyer', header: 'Buyer', value: (r) => (r.buyer ? BUYERS[r.buyer] : 'Not set') };
const read: Column = { id: 'readAt', header: 'Read from Altrumo', value: (r) => readAt(r.readAt), className: 'whitespace-nowrap' };
const sales: Column[] = [
  { id: 'sold', header: 'Sold', value: (r) => r.sold, kind: 'count' },
  { id: 'credit', header: 'On credit', value: (r) => r.credit, kind: 'count' },
  { id: 'cancelled', header: 'Cancelled', value: (r) => r.cancelled, kind: 'count' },
  { id: 'income', header: 'Income (Rs)', value: (r) => r.income, kind: 'money' },
  { id: 'normalPrice', header: 'At normal prices (Rs)', value: (r) => r.normalPrice, kind: 'money' }
];

const COLUMNS: Record<PackageSalesFormat, Column[]> = {
  package: [date, packageName, kind, buyer, ...sales, read],
  day: [date, { id: 'packages', header: 'Different packages', value: (r) => r.packages, kind: 'count-no-total' }, ...sales, read],
  service: [
    date,
    packageName,
    { id: 'code', header: 'Service code', value: (r) => r.serviceCode, className: 'whitespace-nowrap' },
    { id: 'service', header: 'Service', value: (r) => r.serviceName || r.serviceCode, className: 'min-w-48' },
    { id: 'lab', header: 'Lab test', value: (r) => (r.lab ? 'Yes' : 'No') },
    { id: 'count', header: 'Count', value: (r) => r.sold, kind: 'count' },
    { id: 'normalPrice', header: 'At normal prices (Rs)', value: (r) => r.normalPrice, kind: 'money' },
    read
  ]
};

const display = (c: Column, v: CsvValue) => (typeof v !== 'number' ? v : c.kind === 'money' ? amount(v) : whole(v));

export const packageSalesColumns = (format: PackageSalesFormat): ColumnDef<Row>[] =>
  COLUMNS[format].map((c) => ({
    id: c.id,
    header: c.header,
    cell: ({ row }) => display(c, c.value(row.original)),
    meta: { headerClassName: c.kind && 'text-right', cellClassName: c.kind ? 'text-right tabular-nums whitespace-nowrap' : c.className }
  }));

export const packageSalesCsv = (format: PackageSalesFormat) => COLUMNS[format].map((c) => ({ header: c.header, value: c.value }));

export const packageSalesTotals = (rows: Row[], format: PackageSalesFormat): CsvValue[] =>
  COLUMNS[format].map((c, i) => {
    if (i === 0) return 'Total';
    if (c.kind !== 'count' && c.kind !== 'money') return '';
    return Math.round(rows.reduce((t, r) => t + Number(c.value(r)), 0) * 100) / 100;
  });

export const showTotal = (format: PackageSalesFormat, value: CsvValue, index: number) => display(COLUMNS[format][index], value);
