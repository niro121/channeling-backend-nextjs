'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Badge, Checkbox } from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_CENTERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { CenterRecordActions } from './record-actions';

export type CenterRow = {
  id: string;
  name: string;
  code: string | null;
  address: string | null;
  lat: number;
  lng: number;
  radiusMeters: number;
  active: boolean;
};

function CenterNameCell({ id, name }: { id: string; name: string }) {
  const { has } = usePermissions();
  if (has(COURIER_CENTERS_RESOURCE, 'edit')) {
    return (
      <Link
        href={`/centers/${id}/edit`}
        className="max-w-48 truncate block text-primary hover:underline underline-offset-2"
        title={`Edit ${name}`}
      >
        {name}
      </Link>
    );
  }
  return <div className="max-w-48 truncate">{name}</div>;
}

export const CenterColumns: ColumnDef<CenterRow>[] = [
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
    cell: ({ row }) => <CenterNameCell id={row.original.id} name={row.getValue<string>('name')} />
  },
  {
    accessorKey: 'code',
    header: 'Code',
    cell: ({ row }) => {
      const code = row.getValue<string | null>('code');
      return <div className="max-w-28 truncate">{code || '—'}</div>;
    }
  },
  {
    accessorKey: 'address',
    header: 'Address',
    cell: ({ row }) => {
      const address = row.original.address;
      const fallback = `${row.original.lat.toFixed(5)}, ${row.original.lng.toFixed(5)}`;
      return (
        <div className="max-w-56 truncate text-muted-foreground" title={address || fallback}>
          {address || fallback}
        </div>
      );
    }
  },
  {
    accessorKey: 'radiusMeters',
    header: 'Radius',
    cell: ({ row }) => <span>{row.original.radiusMeters}m</span>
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
    cell: ({ row }) => <CenterRecordActions row={row} />
  }
];
