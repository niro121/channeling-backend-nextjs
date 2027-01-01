import { redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_RIDES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { listDriversAction, listRoutesAction } from '@/app/actions/courier.actions';
import RideAssignForm from '../ride-assign-form';

export const dynamic = 'force-dynamic';

export default async function AddRidePage() {
  if (!(await checkPermission(COURIER_RIDES_RESOURCE, 'add'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to assign rides.
      </div>
    );
  }

  const [routesResult, driversResult] = await Promise.all([
    listRoutesAction(true),
    listDriversAction(true)
  ]);

  const routes = routesResult.success ? routesResult.data : [];
  const drivers = driversResult.success ? driversResult.data : [];
  const activeRoutes = routes.filter((r) => r.stops.length > 0);

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Assign Ride</h1>
          <BackButton href="/courier/rides" />
        </div>
        <RideAssignForm
          routes={activeRoutes.map((r) => ({
            id: r.id,
            name: r.name,
            code: r.code,
            stopCount: r.stops.length
          }))}
          drivers={drivers.map((d) => ({
            id: d.id,
            displayName: d.displayName,
            plateNo: d.vehicle?.plateNo ?? null
          }))}
        />
      </div>
    </div>
  );
}
