'use client';

import Link from 'next/link';
import { Plus } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@archmage/ui';
import { usePermissions } from '@/components/hooks/use-permissions';
import {
  ROSTER_OT_REVIEW_KIND_LABELS,
  ROSTER_OT_REVIEW_ROUTES
} from '@/types/overtime';

const NEW_CLAIM_LINKS = [
  {
    href: ROSTER_OT_REVIEW_ROUTES.extra_duty,
    label: ROSTER_OT_REVIEW_KIND_LABELS.extra_duty
  },
  {
    href: ROSTER_OT_REVIEW_ROUTES.night_ot,
    label: ROSTER_OT_REVIEW_KIND_LABELS.night_ot
  },
  {
    href: ROSTER_OT_REVIEW_ROUTES.overnight_ot,
    label: ROSTER_OT_REVIEW_KIND_LABELS.overnight_ot
  }
] as const;

/** Header action for overtime: open one of the three roster OT registers. */
export function OvertimeHeaderActions() {
  const { has } = usePermissions();
  if (!has('overtime-requests', 'add')) return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" className="h-9 gap-1.5">
          <Plus className="h-4 w-4" />
          New OT Request
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {NEW_CLAIM_LINKS.map((item) => (
          <DropdownMenuItem key={item.href} asChild>
            <Link href={item.href}>{item.label}</Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
