'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Row } from '@tanstack/react-table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  DataTableRowActions,
  useToast
} from '@archmage/ui';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import {
  checkCenterHasLinkedRecords,
  deleteCenterAction
} from '@/app/actions/courier.actions';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_CENTERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import type { CenterRow } from './columns';

type CenterActionsProps = {
  row: Row<CenterRow>;
};

export function CenterRecordActions({ row }: CenterActionsProps) {
  const center = row.original;
  const router = useRouter();
  const { toast } = useToast();
  const { has } = usePermissions();
  const canEdit = has(COURIER_CENTERS_RESOURCE, 'edit');
  const canDelete = has(COURIER_CENTERS_RESOURCE, 'delete');
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [fetchingCheck, setFetchingCheck] = React.useState(false);
  const [linkInfo, setLinkInfo] = React.useState<{
    routeStops: number;
    rideStops: number;
  } | null>(null);

  if (!canEdit && !canDelete) return null;

  const handleDeleteClick = async () => {
    setFetchingCheck(true);
    try {
      const result = await checkCenterHasLinkedRecords(center.id);
      if (!result.success) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: result.message || 'Could not check linked records.'
        });
        return;
      }
      setLinkInfo({
        routeStops: result.data.routeStops,
        rideStops: result.data.rideStops
      });
      setShowConfirm(true);
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not check linked records.'
      });
    } finally {
      setFetchingCheck(false);
    }
  };

  const onConfirm = async () => {
    try {
      setLoading(true);
      const res = await deleteCenterAction(center.id);
      if (!res.success) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: res.message || 'Could not delete center.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Center was deleted.'
      });
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not delete center.'
      });
    } finally {
      setLoading(false);
      setShowConfirm(false);
      setLinkInfo(null);
    }
  };

  const description =
    linkInfo == null
      ? 'Loading…'
      : linkInfo.rideStops > 0
        ? `This center is used on ${linkInfo.rideStops} ride stop(s) and cannot be deleted until those rides are removed from history constraints.`
        : linkInfo.routeStops > 0
          ? `This center is on ${linkInfo.routeStops} route stop(s). Deleting will remove it from those routes permanently.`
          : 'This action cannot be undone. The center will be permanently deleted.';

  const blockedByRides = (linkInfo?.rideStops ?? 0) > 0;

  return (
    <>
      <DataTableRowActions>
        {canEdit ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={() => router.push(`/centers/${center.id}/edit`)}
          >
            <Pencil className="h-4 w-4" />
            <span className="sr-only">Edit</span>
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
            onClick={() => void handleDeleteClick()}
            disabled={fetchingCheck}
          >
            {fetchingCheck ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Trash2 className="h-4 w-4" />
            )}
            <span className="sr-only">Delete</span>
          </Button>
        ) : null}
      </DataTableRowActions>

      <AlertDialog
        open={showConfirm}
        onOpenChange={(open) => {
          setShowConfirm(open);
          if (!open) setLinkInfo(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this center?</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
            {!blockedByRides ? (
              <AlertDialogAction onClick={onConfirm} disabled={loading}>
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete'}
              </AlertDialogAction>
            ) : null}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
