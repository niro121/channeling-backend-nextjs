'use client';

import { ColumnDef } from '@tanstack/react-table';
import { Badge, Checkbox } from '@archmage/ui';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/utils/date';
import { format, parseISO, isValid } from 'date-fns';
import AssignmentRecordActions from './record-actions';
import type { ShiftAssignmentRecord } from '@/types/roster';

function formatDisplayDate(value: string | null): string {
  if (!value) return '—';
  const parsed = parseISO(value);
  if (!isValid(parsed)) return '—';
  return format(parsed, 'dd MMM yyyy');
}

export const assignmentColumns: ColumnDef<ShiftAssignmentRecord>[] = [
  {
    id: 'select',
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && 'indeterminate')
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
        className="translate-y-0.5"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
        className="translate-y-0.5"
      />
    ),
    enableSorting: false,
    enableHiding: false
  },
  {
    accessorKey: 'staffCode',
    header: () => <span className="whitespace-nowrap">Staff ID</span>,
    cell: ({ row }) => (
      <span className="font-medium tabular-nums">
        {row.original.staffCode?.trim() || '—'}
      </span>
    )
  },
  {
    accessorKey: 'staffName',
    header: () => <span className="whitespace-nowrap">Staff Name</span>,
    cell: ({ row }) => <span>{row.original.staffName?.trim() || '—'}</span>
  },
  {
    accessorKey: 'department',
    header: () => (
      <span className="whitespace-nowrap">Roster Department</span>
    ),
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.department?.trim() || '—'}
      </span>
    )
  },
  {
    accessorKey: 'unit',
    header: 'Unit',
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.unit?.trim() || '—'}
      </span>
    )
  },
  {
    accessorKey: 'designation',
    header: 'Designation',
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.designation?.trim() || '—'}
      </span>
    )
  },
  {
    accessorKey: 'shiftTypeName',
    header: () => <span className="whitespace-nowrap">Assigned Shift</span>,
    cell: ({ row }) => (
      <span>{row.original.shiftTypeName?.trim() || '—'}</span>
    )
  },
  {
    accessorKey: 'effectiveFrom',
    header: () => <span className="whitespace-nowrap">Effective From</span>,
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatDisplayDate(row.original.effectiveFrom)}
      </span>
    )
  },
  {
    accessorKey: 'effectiveTo',
    header: () => <span className="whitespace-nowrap">Effective To</span>,
    cell: ({ row }) => (
      <span className="whitespace-nowrap tabular-nums">
        {formatDisplayDate(row.original.effectiveTo)}
      </span>
    )
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => {
      const status = row.original.status;
      return (
        <Badge
          variant="secondary"
          className={cn(
            'rounded-full border-0 font-medium capitalize',
            status === 'active' &&
              'bg-emerald-100 text-emerald-700 hover:bg-emerald-100',
            status === 'pending' &&
              'bg-orange-100 text-orange-700 hover:bg-orange-100',
            status === 'inactive' &&
              'bg-muted text-muted-foreground hover:bg-muted'
          )}
        >
          {status}
        </Badge>
      );
    }
  },
  {
    id: 'updated',
    header: 'Updated',
    cell: ({ row }) => (
      <div className="flex flex-col gap-1">
        <span className="text-xs">{row.original.updatedUser?.name || '—'}</span>
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {formatDateTime(row.original.updatedAt)}
        </span>
      </div>
    )
  },
  {
    id: 'created',
    header: 'Created',
    cell: ({ row }) => (
      <div className="flex flex-col gap-1">
        <span className="text-xs">{row.original.createdUser?.name || '—'}</span>
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {formatDateTime(row.original.createdAt)}
        </span>
      </div>
    )
  },
  {
    id: 'actions',
    header: () => <div>Actions</div>,
    cell: ({ row }) => <AssignmentRecordActions record={row.original} />,
    enableHiding: false
  }
];
