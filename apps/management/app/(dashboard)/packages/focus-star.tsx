'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Button, useToast } from '@archmage/ui';
import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import { setPackageFocusAction } from '@/app/actions/packages.actions';
import { useFeatures } from '@/app/(dashboard)/features-context';

/** Stars a package to focus on. Without the edit privilege it only shows the star. */
export function FocusStar({ id, name, focus }: { id: string; name: string; focus: boolean }) {
  const canEdit = useFeatures().packages.edit;
  const router = useRouter();
  const { toast } = useToast();
  const [saving, startSaving] = React.useTransition();
  const [shown, setShown] = React.useOptimistic(focus);
  const icon = <Star className={cn('h-4 w-4', shown ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground')} aria-hidden />;

  if (!canEdit) return shown ? <span title="Focus package">{icon}<span className="sr-only">Focus package</span></span> : null;

  const toggle = () =>
    startSaving(async () => {
      setShown(!focus);
      const res = await setPackageFocusAction(id, !focus).catch(() => ({ success: false as const, message: 'Could not save the star.' }));
      if (!res.success) toast({ variant: 'destructive', title: 'Error', description: res.message });
      else router.refresh();
    });

  return (
    <Button variant="ghost" size="icon" className="h-8 w-8 cursor-pointer" aria-pressed={shown} disabled={saving} onClick={toggle} title={shown ? 'Remove the star' : 'Star as a focus package'}>
      {icon}
      <span className="sr-only">Focus on {name}</span>
    </Button>
  );
}
