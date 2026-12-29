'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Label,
  useToast
} from '@archmage/ui';
import { Ban, Loader2 } from 'lucide-react';
import { cancelRideAction, reassignRideAction } from '@/app/actions/courier.actions';
import { useInnerPageHeader } from '@/app/(dashboard)/page-header-context';

export type RideDetailData = {
  id: string;
  code: string;
  status: string;
  routeName: string;
  driverId: string;
  driverName: string;
  driverStatus: string;
  driverLastSeenAt: string | null;
  driverLastLat: number | null;
  driverLastLng: number | null;
  vehicleLabel: string | null;
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  progress: { collected: number; skipped: number; pending: number; total: number };
  stops: {
    id: string;
    sequence: number;
    status: string;
    centerName: string;
    centerAddress: string | null;
    radiusMeters: number;
    collectedAt: string | null;
    collectedLat: number | null;
    collectedLng: number | null;
    collectedAccuracy: number | null;
    skippedAt: string | null;
  }[];
};

const styleClasses = {
  parentDiv: 'grid w-full grid-cols-1 items-center gap-4 sm:grid-cols-4',
  labelClassName: 'text-sm text-black font-semibold capitalize',
  inputClassName: 'col-span-full w-full min-w-0 sm:col-span-3'
};

function stopBadgeVariant(status: string): 'default' | 'secondary' | 'outline' | 'destructive' {
  if (status === 'COLLECTED') return 'default';
  if (status === 'SKIPPED') return 'secondary';
  return 'outline';
}

export function RideDetail({
  ride,
  drivers,
  canEdit,
  canCancel
}: {
  ride: RideDetailData;
  drivers: { id: string; displayName: string }[];
  canEdit: boolean;
  canCancel: boolean;
}) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [driverId, setDriverId] = useState(ride.driverId);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);

  const allowCancel =
    canCancel && (ride.status === 'ASSIGNED' || ride.status === 'IN_PROGRESS');
  const allowReassign = canEdit && ride.status === 'ASSIGNED';
  const inProgressWithCollects =
    ride.status === 'IN_PROGRESS' && ride.progress.collected > 0;

  useInnerPageHeader({ title: ride.code, subtitle: ride.routeName });

  function confirmCancel() {
    start(async () => {
      const res = await cancelRideAction(ride.id);
      if (!res.success) {
        toast({ title: 'Cancel failed', description: res.message, variant: 'destructive' });
        setShowCancelConfirm(false);
        return;
      }
      toast({ variant: 'success', title: 'Success', description: 'Ride canceled.' });
      setShowCancelConfirm(false);
      router.refresh();
    });
  }

  function reassign() {
    start(async () => {
      const res = await reassignRideAction(ride.id, driverId);
      if (!res.success) {
        toast({ title: 'Reassign failed', description: res.message, variant: 'destructive' });
        return;
      }
      toast({ variant: 'success', title: 'Success', description: 'Driver updated.' });
      router.refresh();
    });
  }

  return (
    <div className="w-full space-y-6">
      <div className="flex w-full flex-col gap-4 rounded-lg border p-6">
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Code</Label>
          <div className={`${styleClasses.inputClassName} flex flex-wrap items-center gap-2`}>
            <span className="font-medium">{ride.code}</span>
            <Badge variant="secondary">{ride.status}</Badge>
          </div>
        </div>
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Route</Label>
          <div className={styleClasses.inputClassName}>{ride.routeName}</div>
        </div>
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Driver</Label>
          <div className={styleClasses.inputClassName}>
            {ride.driverName}
            {ride.vehicleLabel ? ` · ${ride.vehicleLabel}` : ''}
          </div>
        </div>
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Driver presence</Label>
          <div className={`${styleClasses.inputClassName} text-sm text-muted-foreground`}>
            Status: {ride.driverStatus}
            {ride.driverLastSeenAt ? ` · Last seen: ${ride.driverLastSeenAt}` : ' · No heartbeat yet'}
            {ride.driverLastLat != null && ride.driverLastLng != null
              ? ` · ${ride.driverLastLat.toFixed(5)}, ${ride.driverLastLng.toFixed(5)}`
              : ''}
          </div>
        </div>
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Progress</Label>
          <div className={styleClasses.inputClassName}>
            {ride.progress.collected} collected · {ride.progress.skipped} skipped ·{' '}
            {ride.progress.pending} pending ({ride.progress.total} stops)
          </div>
        </div>
        <div className={styleClasses.parentDiv}>
          <Label className={styleClasses.labelClassName}>Schedule</Label>
          <div className={`${styleClasses.inputClassName} text-sm text-muted-foreground`}>
            Scheduled: {ride.scheduledAt ?? '—'}
            {ride.startedAt ? ` · Started: ${ride.startedAt}` : ''}
            {ride.completedAt ? ` · Completed: ${ride.completedAt}` : ''}
          </div>
        </div>
      </div>

      <div className="flex w-full flex-col gap-4 rounded-lg border p-6">
        <h3 className="text-lg font-semibold">Stops</h3>
        <p className="text-sm text-muted-foreground">
          Status updates from the Expo driver app (collect / skip). Refresh to see the latest.
        </p>
        <ol className="divide-y overflow-hidden rounded-lg border">
          {ride.stops.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
              <span className="w-6 shrink-0 text-sm text-muted-foreground">{s.sequence}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{s.centerName}</p>
                {s.centerAddress ? (
                  <p className="truncate text-xs text-muted-foreground">{s.centerAddress}</p>
                ) : null}
                {s.status === 'COLLECTED' ? (
                  <p className="text-xs text-muted-foreground">
                    Collected {s.collectedAt ?? '—'}
                    {s.collectedLat != null && s.collectedLng != null
                      ? ` · ${s.collectedLat.toFixed(5)}, ${s.collectedLng.toFixed(5)}`
                      : ''}
                    {s.collectedAccuracy != null ? ` · ±${Math.round(s.collectedAccuracy)}m` : ''}
                    {` · radius ${s.radiusMeters}m`}
                  </p>
                ) : s.status === 'SKIPPED' ? (
                  <p className="text-xs text-muted-foreground">
                    Skipped {s.skippedAt ?? '—'}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">Within {s.radiusMeters}m to collect</p>
                )}
              </div>
              <Badge variant={stopBadgeVariant(s.status)}>{s.status}</Badge>
            </li>
          ))}
        </ol>
      </div>

      {allowReassign ? (
        <div className="flex w-full flex-col gap-4 rounded-lg border p-6">
          <h3 className="text-lg font-semibold">Reassign driver</h3>
          <p className="text-sm text-muted-foreground">
            Only rides that have not been started (ASSIGNED) can be reassigned.
          </p>
          {/* Native select — CustomSelectField uses Formik ErrorMessage and crashes outside a Formik form. */}
          <div className={styleClasses.parentDiv}>
            <Label htmlFor="reassignDriverId" className={styleClasses.labelClassName}>
              Driver <span className="text-red-600">*</span>
            </Label>
            <div className={styleClasses.inputClassName}>
              <select
                id="reassignDriverId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
              >
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row justify-end gap-3">
            <Button
              size="sm"
              type="button"
              className="w-full sm:w-auto gap-1 text-white px-6"
              disabled={pending || driverId === ride.driverId}
              onClick={reassign}
            >
              Save driver
            </Button>
          </div>
        </div>
      ) : ride.status === 'IN_PROGRESS' && canEdit ? (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          This ride is in progress — reassign is disabled so the Expo driver keeps the same assignment.
        </div>
      ) : null}

      <div className="flex flex-col sm:flex-row justify-end gap-3">
        <Button
          size="sm"
          variant="outline"
          className="w-full sm:w-24 gap-1 border-red-500 text-red-500 transition-colors ease-in-out duration-100 hover:bg-red-500 hover:text-white"
          type="button"
          onClick={() => router.push('/courier/rides')}
        >
          <Ban className="h-4 w-4" />
          <span>Back</span>
        </Button>
        {allowCancel ? (
          <Button
            size="sm"
            type="button"
            variant="destructive"
            className="w-full sm:w-auto gap-1 px-6"
            disabled={pending}
            onClick={() => setShowCancelConfirm(true)}
          >
            Cancel ride
          </Button>
        ) : null}
      </div>

      <AlertDialog open={showCancelConfirm} onOpenChange={setShowCancelConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this ride?</AlertDialogTitle>
            <AlertDialogDescription>
              {inProgressWithCollects
                ? `This ride is in progress with ${ride.progress.collected} collected stop(s). Cancel anyway?`
                : 'The ride will be marked canceled. This cannot be undone from the driver app.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Keep ride</AlertDialogCancel>
            <AlertDialogAction onClick={confirmCancel} disabled={pending}>
              {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cancel ride'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
