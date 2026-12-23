'use client';

import Link from 'next/link';
import { Button } from '@archmage/ui';
import { Plus } from 'lucide-react';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_RIDES_RESOURCE } from '@/lib/courier/management-user-group-scope';

export function RidesToolbarRight() {
  const { has } = usePermissions();
  if (!has(COURIER_RIDES_RESOURCE, 'add')) return null;

  return (
    <Link href="/courier/rides/add">
      <Button size="sm" className="gap-1.5 h-9 cursor-pointer">
        <Plus className="h-4 w-4" />
        <span className="sr-only sm:not-sr-only sm:whitespace-nowrap">Assign</span>
      </Button>
    </Link>
  );
}
