'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Badge, Checkbox } from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_DRIVERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { DriverRecordActions } from './record-actions';

function DriverNameCell({ id, displayName }: { id: string; displayName: string }) {
  const { has } = usePermissions();
  if (has(COURIER_DRIVERS_RESOURCE, 'edit')) {
    return (
      <Link
        href={`/courier/drivers/${id}/edit`}
        className="max-w-40 truncate block text-primary hover:underline underline-offset-2"
      >
        {displayName}
      </Link>
    );
  }
  return <div className="max-w-40 truncate">{displayName}</div>;
}

export type DriverRow = {
  id: string;
  displayName: string;
  email: string;
  phone: string | null;
  plateNo: string | null;
  status: string;
  active: boolean;
  rideCount: number;
};

export const DriverColumns: ColumnDef<DriverRow>[] = [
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
    accessorKey: 'displayName',
    header: 'Name',
    cell: ({ row }) => (
      <DriverNameCell id={row.original.id} displayName={row.original.displayName} />
    )
  },
  {
    accessorKey: 'email',
    header: 'Email',
    cell: ({ row }) => <div className="max-w-48 truncate">{row.original.email}</div>
  },
  {
    accessorKey: 'plateNo',
    header: 'Plate',
    cell: ({ row }) => <span>{row.original.plateNo || '—'}</span>
  },
  {
    accessorKey: 'status',
    header: 'Online',
    cell: ({ row }) => <Badge variant="outline">{row.original.status}</Badge>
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
    cell: ({ row }) => <DriverRecordActions row={row} />
  }
];
