'use client';

import { ColumnDef } from '@tanstack/react-table';
import OvernightOtRecordActions from './record-actions';
import type { OvernightOtRecord } from '@/types/overtime';

type OvernightOtColumnsOptions = {
  onEdit?: (record: OvernightOtRecord) => void;
};

export function createOvernightOtColumns(
  options?: OvernightOtColumnsOptions
): ColumnDef<OvernightOtRecord>[] {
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
        <OvernightOtRecordActions row={row} onEdit={options?.onEdit} />
      )
    }
  ];
}
