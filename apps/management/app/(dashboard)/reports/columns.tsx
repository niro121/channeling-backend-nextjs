'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';

export type ReportListItem = { id: string; rank: number; name: string; description: string; route: string };

export const reportColumns: ColumnDef<ReportListItem>[] = [
  { accessorKey: 'rank', header: '#', cell: ({ row }) => <span className="font-mono text-sm text-muted-foreground">{row.original.rank}</span> },
  {
    accessorKey: 'name',
    header: 'Report',
    cell: ({ row }) => (
      <Link href={row.original.route} className="font-medium text-primary underline-offset-2 hover:underline">
        {row.original.name}
      </Link>
    )
  },
  { accessorKey: 'description', header: 'Description', cell: ({ row }) => <span className="text-muted-foreground">{row.original.description}</span> }
];
