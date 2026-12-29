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
  checkDriverHasLinkedRecords,
  deleteDriverAction
} from '@/app/actions/courier.actions';
import { usePermissions } from '@/components/hooks/use-permissions';
import { COURIER_DRIVERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import type { DriverRow } from './columns';

export function DriverRecordActions({ row }: { row: Row<DriverRow> }) {
  const driver = row.original;
  const router = useRouter();
  const { toast } = useToast();
  const { has } = usePermissions();
  const canEdit = has(COURIER_DRIVERS_RESOURCE, 'edit');
  const canDelete = has(COURIER_DRIVERS_RESOURCE, 'delete');
  const [showConfirm, setShowConfirm] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [fetchingCheck, setFetchingCheck] = React.useState(false);
  const [rides, setRides] = React.useState<number | null>(null);

  if (!canEdit && !canDelete) return null;

  const handleDeleteClick = async () => {
    setFetchingCheck(true);
    try {
      const result = await checkDriverHasLinkedRecords(driver.id);
      if (!result.success) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: result.message || 'Could not check linked records.'
        });
        return;
      }
      setRides(result.data.rides);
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
      const res = await deleteDriverAction(driver.id);
      if (!res.success) {
        toast({
          variant: 'destructive',
          title: 'Error',
          description: res.message || 'Could not delete driver.'
        });
        return;
      }
      toast({
        variant: 'success',
        title: 'Success',
        description: 'Driver was deleted.'
      });
      router.refresh();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Error',
        description: error instanceof Error ? error.message : 'Could not delete driver.'
      });
    } finally {
      setLoading(false);
      setShowConfirm(false);
      setRides(null);
    }
  };

  const blocked = (rides ?? 0) > 0;
  const description =
    rides == null
      ? 'Loading…'
      : blocked
        ? `This driver has ${rides} ride(s) and cannot be deleted.`
        : 'This action cannot be undone. The driver link will be permanently deleted (vehicle rows are kept).';

  return (
    <>
      <DataTableRowActions>
        {canEdit ? (
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-muted-foreground hover:text-foreground"
            onClick={() => router.push(`/courier/drivers/${driver.id}/edit`)}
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
          if (!open) setRides(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this driver?</AlertDialogTitle>
            <AlertDialogDescription>{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
            {!blocked ? (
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
