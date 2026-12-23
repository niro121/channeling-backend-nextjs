import { notFound, redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission, checkRouteAccess } from '@/lib/server-permissions';
import { COURIER_RIDES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { getRideAction, listDriversAction } from '@/app/actions/courier.actions';
import { RideDetail } from '../ride-detail';

export const dynamic = 'force-dynamic';

function fmt(d: Date | null | undefined) {
  if (!d) return null;
  return d.toLocaleString();
}

export default async function RideDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const canView = await checkRouteAccess('/courier/rides');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to view rides.
      </div>
    );
  }

  const { id } = await params;
  const [rideResult, driversResult, canEdit, canCancel] = await Promise.all([
    getRideAction(id),
    listDriversAction(true),
    checkPermission(COURIER_RIDES_RESOURCE, 'edit'),
    checkPermission(COURIER_RIDES_RESOURCE, 'delete')
  ]);

  if (!rideResult.success || !rideResult.data) {
    notFound();
  }

  const ride = rideResult.data;
  const drivers = driversResult.success
    ? driversResult.data.map((d) => ({ id: d.id, displayName: d.displayName }))
    : [];

  if (!drivers.some((d) => d.id === ride.driverId)) {
    drivers.unshift({ id: ride.driver.id, displayName: ride.driver.displayName });
  }

  const collected = ride.stops.filter((s) => s.status === 'COLLECTED').length;
  const skipped = ride.stops.filter((s) => s.status === 'SKIPPED').length;
  const pending = ride.stops.filter((s) => s.status === 'PENDING').length;

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Ride Details</h1>
          <BackButton href="/courier/rides" />
        </div>
        <RideDetail
          ride={{
            id: ride.id,
            code: ride.code,
            status: ride.status,
            routeName: ride.route.name,
            driverId: ride.driverId,
            driverName: ride.driver.displayName,
            driverStatus: ride.driver.status,
            driverLastSeenAt: fmt(ride.driver.lastSeenAt),
            driverLastLat: ride.driver.lastLat,
            driverLastLng: ride.driver.lastLng,
            vehicleLabel: ride.vehicle?.plateNo ?? ride.vehicle?.label ?? null,
            scheduledAt: fmt(ride.scheduledAt),
            startedAt: fmt(ride.startedAt),
            completedAt: fmt(ride.completedAt),
            progress: { collected, skipped, pending, total: ride.stops.length },
            stops: ride.stops.map((s) => ({
              id: s.id,
              sequence: s.sequence,
              status: s.status,
              centerName: s.center.name,
              centerAddress: s.center.address,
              radiusMeters: s.center.radiusMeters,
              collectedAt: fmt(s.collectedAt),
              collectedLat: s.collectedLat,
              collectedLng: s.collectedLng,
              collectedAccuracy: s.collectedAccuracy,
              skippedAt: fmt(s.skippedAt)
            }))
          }}
          drivers={drivers}
          canEdit={canEdit}
          canCancel={canCancel}
        />
      </div>
    </div>
  );
}
