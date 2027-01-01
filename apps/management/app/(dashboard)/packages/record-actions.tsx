'use client';

import { useRouter } from 'next/navigation';
import { Row } from '@tanstack/react-table';
import { Button, DataTableRowActions } from '@archmage/ui';
import { Pencil } from 'lucide-react';
import { useFeatures } from '@/app/(dashboard)/features-context';
import type { PackageListRow } from '@/lib/packages/packages.service';

export function PackageRecordActions({ row }: { row: Row<PackageListRow> }) {
  const router = useRouter();
  if (!useFeatures().packages.edit) return null;
  return (
    <DataTableRowActions>
      <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" onClick={() => router.push(`/packages/${row.original.id}/edit`)}>
        <Pencil className="h-4 w-4" />
        <span className="sr-only">Edit</span>
      </Button>
    </DataTableRowActions>
  );
}
