'use client';

import Link from 'next/link';
import { ColumnDef } from '@tanstack/react-table';
import { Badge } from '@archmage/ui';
import { useFeatures } from '@/app/(dashboard)/features-context';
import type { PackageListRow } from '@/lib/packages/packages.service';
import { FocusStar } from './focus-star';
import { PackageRecordActions } from './record-actions';

export const BUYER_NAMES = { company: 'Company', public: 'Public' } as const;

function PackageNameCell({ id, name }: { id: string; name: string }) {
  if (useFeatures().packages.edit) {
    return (
      <Link href={`/packages/${id}/edit`} className="block max-w-96 truncate text-primary underline-offset-2 hover:underline" title={`Edit ${name}`}>
        {name}
      </Link>
    );
  }
  return (
    <div className="max-w-96 truncate" title={name}>
      {name}
    </div>
  );
}

export const PackageColumns: ColumnDef<PackageListRow>[] = [
  { accessorKey: 'focus', header: () => <span className="sr-only">Focus</span>, cell: ({ row }) => <FocusStar id={row.original.id} name={row.original.name} focus={row.original.focus} /> },
  { accessorKey: 'name', header: 'Name', cell: ({ row }) => <PackageNameCell id={row.original.id} name={row.original.name} /> },
  { accessorKey: 'codes', header: 'Code', cell: ({ row }) => <span className="whitespace-nowrap">{row.original.codes || '—'}</span> },
  {
    accessorKey: 'tests',
    header: 'Contains',
    cell: ({ row: { original: p } }) => <span className="whitespace-nowrap text-muted-foreground">{p.tests + p.others ? `${p.tests} lab tests, ${p.others} other` : '—'}</span>
  },
  { accessorKey: 'wellness', header: 'Kind', cell: ({ row }) => <Badge variant={row.original.wellness ? 'secondary' : 'outline'}>{row.original.wellness ? 'Wellness' : 'Not wellness'}</Badge> },
  {
    accessorKey: 'buyer',
    header: 'Buyer',
    cell: ({ row: { original: p } }) => (
      <span className="whitespace-nowrap">
        {p.buyer ? BUYER_NAMES[p.buyer] : 'Not set'}
        {p.buyer && !p.chosen && <span className="text-xs text-muted-foreground"> (from the name)</span>}
      </span>
    )
  },
  {
    accessorKey: 'listed',
    header: 'Altrumo',
    cell: ({ row }) => (row.original.listed ? <Badge variant="secondary">In the list</Badge> : <Badge variant="outline">Removed</Badge>)
  },
  { id: 'actions', cell: ({ row }) => <PackageRecordActions row={row} /> }
];
