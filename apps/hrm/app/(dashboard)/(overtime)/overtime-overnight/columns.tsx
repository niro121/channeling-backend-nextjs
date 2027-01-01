'use client';

import { ColumnDef } from '@tanstack/react-table';
import OvernightOtRecordActions from './record-actions';
import type { OvernightOtRecord } from '@/types/overtime';
import { splitShiftLabel } from '@/lib/helpers/overtime/shift-label.helper';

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
          <span className="font-medium whitespace-nowrap">{row.original.staffName}</span>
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
      cell: ({ row }) => {
        const { code, detail } = splitShiftLabel(row.original.shiftLabel);
        if (!code) {
          return <span className="whitespace-nowrap">{detail || '—'}</span>;
        }
        return (
          <div className="flex flex-col">
            <span className="whitespace-nowrap text-xs text-muted-foreground">{code}</span>
            <span className="whitespace-nowrap font-medium">
              {detail}
            </span>
          </div>
        );
      }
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
