'use client';

import { ColumnDef } from '@tanstack/react-table';
import NightOtRecordActions from './record-actions';
import type { NightOtRecord } from '@/types/overtime';

type NightOtColumnsOptions = {
  onEdit?: (record: NightOtRecord) => void;
};

export function createNightOtColumns(
  options?: NightOtColumnsOptions
): ColumnDef<NightOtRecord>[] {
  return [
    {
      accessorKey: 'formNumber',
      header: 'ID',
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium tabular-nums">
          {row.original.formNumber}
        </span>
      )
    },
    {
      accessorKey: 'staffName',
      header: 'Staff',
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col">
          <span className="font-medium">{row.original.staffName}</span>
          <span className="text-xs text-muted-foreground">
            {row.original.staffCode || '—'}
          </span>
        </div>
      )
    },
    {
      accessorKey: 'shiftDate',
      header: 'Date',
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums">
          {row.original.shiftDate.slice(0, 10)}
        </span>
      )
    },
    {
      accessorKey: 'shiftLabel',
      header: 'Duty',
      cell: ({ row }) => <span>{row.original.shiftLabel || '—'}</span>
    },
    {
      accessorKey: 'hours',
      header: 'Hours',
      cell: ({ row }) => (
        <span className="tabular-nums">{row.original.hours}h</span>
      )
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <span className="capitalize">{row.original.status}</span>
      )
    },
    {
      id: 'actions',
      header: '',
      cell: ({ row }) => (
        <NightOtRecordActions row={row} onEdit={options?.onEdit} />
      )
    }
  ];
}
