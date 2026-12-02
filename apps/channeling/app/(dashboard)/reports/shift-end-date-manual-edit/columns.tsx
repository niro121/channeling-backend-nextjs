'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import moment from 'moment';
import type { ShiftEndDateManualEditReportRow } from '@/types/reports/shift-end-date-manual-edit';
import {
  formatDurationChangeLabel,
  shiftEndChangeTypeLabel,
} from '@/lib/shift-end-date-manual-edit-report';

function formatIsoLocal(value: string | null | undefined): ReactNode {
  if (!value) return '—';
  const m = moment(value);
  if (!m.isValid()) return value;
  return (
    <div className="flex min-w-[140px] flex-col">
      <span>{m.format('YYYY-MM-DD')}</span>
      <span className="text-xs text-muted-foreground">{m.format('HH:mm:ss')}</span>
    </div>
  );
}

export const ShiftEndDateManualEditColumns: ColumnDef<ShiftEndDateManualEditReportRow>[] = [
  {
    id: 'no',
    header: 'No.',
    cell: ({ row }) => <span className="tabular-nums">{row.index + 1}</span>,
  },
  {
    accessorKey: 'createdAt',
    header: 'Date & Time',
    cell: ({ row }) => {
      const date = row.getValue<Date>('createdAt');
      if (!date) return '—';
      return (
        <div className="flex min-w-[140px] flex-col">
          <span>{moment(date).format('YYYY-MM-DD')}</span>
          <span className="text-xs text-muted-foreground">{moment(date).format('HH:mm:ss')}</span>
        </div>
      );
    },
  },
  {
    accessorKey: 'shiftId',
    header: 'Shift',
    cell: ({ row }) => {
      const id = row.original.shiftId;
      if (!id) return '—';
      return (
        <Link
          href={`/shifts/${id}`}
          className="font-mono text-xs text-primary underline-offset-2 hover:underline"
        >
          {id.slice(-8)}
        </Link>
      );
    },
  },
  {
    accessorKey: 'cashierUserName',
    header: 'Cashier',
    cell: ({ row }) => row.original.cashierUserName ?? row.original.cashierUserId ?? '—',
  },
  {
    accessorKey: 'locationName',
    header: 'Location',
    cell: ({ row }) => row.original.locationName ?? '—',
  },
  {
    accessorKey: 'shiftStartedAt',
    header: 'Shift Start',
    cell: ({ row }) => {
      const date = row.original.shiftStartedAt;
      if (!date) return '—';
      return (
        <div className="flex min-w-[140px] flex-col">
          <span>{moment(date).format('YYYY-MM-DD')}</span>
          <span className="text-xs text-muted-foreground">{moment(date).format('HH:mm:ss')}</span>
        </div>
      );
    },
  },
  {
    id: 'previousEndsAt',
    header: 'Old End',
    cell: ({ row }) => formatIsoLocal(row.original.previousEndsAt),
  },
  {
    id: 'newEndsAt',
    header: 'New End',
    cell: ({ row }) => formatIsoLocal(row.original.newEndsAt),
  },
  {
    id: 'durationChange',
    header: 'Duration Change',
    cell: ({ row }) => {
      const mins = row.original.durationDeltaMinutes;
      const label = formatDurationChangeLabel(mins);
      const cls =
        mins == null
          ? ''
          : mins > 0
            ? 'text-emerald-700'
            : mins < 0
              ? 'text-red-700'
              : '';
      return <span className={`tabular-nums ${cls}`.trim()}>{label}</span>;
    },
  },
  {
    accessorKey: 'changeType',
    header: 'Change',
    cell: ({ row }) => shiftEndChangeTypeLabel(row.original.changeType),
  },
  {
    accessorKey: 'shiftStatusLabel',
    header: 'Status at Edit',
    cell: ({ row }) => row.original.shiftStatusLabel || '—',
  },
  {
    accessorKey: 'editedByUserName',
    header: 'Edited by',
    cell: ({ row }) => row.original.editedByUserName ?? row.original.editedByUserId ?? '—',
  },
  {
    accessorKey: 'reason',
    header: 'Reason',
    cell: ({ row }) => {
      const reason = (row.original.reason ?? '').trim();
      return reason || '—';
    },
  },
];
