'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@archmage/ui';

export type RideRow = {
  id: string;
  code: string;
  status: string;
  routeName: string;
  driverName: string;
  stopCount: number;
  collectedCount: number;
  scheduledAt: string | null;
};

export const RideColumns: ColumnDef<RideRow>[] = [
  {
    accessorKey: 'code',
    header: 'Code',
    cell: ({ row }) => (
      <Link
        href={`/courier/rides/${row.original.id}`}
        className="max-w-40 truncate block text-primary hover:underline underline-offset-2"
      >
        {row.original.code}
      </Link>
    )
  },
  {
    accessorKey: 'routeName',
    header: 'Route',
    cell: ({ row }) => <div className="max-w-40 truncate">{row.original.routeName}</div>
  },
  {
    accessorKey: 'driverName',
    header: 'Driver',
    cell: ({ row }) => <div className="max-w-36 truncate">{row.original.driverName}</div>
  },
  {
    id: 'progress',
    header: 'Progress',
    cell: ({ row }) => (
      <span className="text-sm tabular-nums">
        {row.original.collectedCount}/{row.original.stopCount} collected
      </span>
    )
  },
  {
    accessorKey: 'scheduledAt',
    header: 'Scheduled',
    cell: ({ row }) => (
      <span className="text-sm text-muted-foreground">{row.original.scheduledAt || '—'}</span>
    )
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => <Badge variant="outline">{row.original.status}</Badge>
  }
];
