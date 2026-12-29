'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Badge, Checkbox } from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_ROUTES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { RouteRecordActions } from './record-actions';

export type RouteRow = {
  id: string;
  name: string;
  code: string | null;
  active: boolean;
  stopCount: number;
  stopNames: string[];
  rideCount: number;
};

function RouteNameCell({ id, name }: { id: string; name: string }) {
  const { has } = usePermissions();
  if (has(COURIER_ROUTES_RESOURCE, 'edit')) {
    return (
      <Link
        href={`/courier/routes/${id}/edit`}
        className="max-w-48 truncate block text-primary hover:underline underline-offset-2"
      >
        {name}
      </Link>
    );
  }
  return <div className="max-w-48 truncate">{name}</div>;
}

export const RouteColumns: ColumnDef<RouteRow>[] = [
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
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => <RouteNameCell id={row.original.id} name={row.original.name} />
  },
  {
    accessorKey: 'code',
    header: 'Code',
    cell: ({ row }) => <div className="max-w-28 truncate">{row.original.code || '—'}</div>
  },
  {
    id: 'stops',
    header: 'Stops',
    cell: ({ row }) => (
      <div className="max-w-56 truncate text-muted-foreground" title={row.original.stopNames.join(' → ')}>
        {row.original.stopCount} · {row.original.stopNames.join(' → ') || '—'}
      </div>
    )
  },
  {
    accessorKey: 'rideCount',
    header: 'Rides',
    cell: ({ row }) => <span>{row.original.rideCount}</span>
  },
  {
    accessorKey: 'active',
    header: 'Status',
    cell: ({ row }) =>
      row.original.active ? (
        <Badge variant="secondary">Active</Badge>
      ) : (
        <Badge variant="outline">Inactive</Badge>
      )
  },
  {
    id: 'actions',
    cell: ({ row }) => <RouteRecordActions row={row} />
  }
];
