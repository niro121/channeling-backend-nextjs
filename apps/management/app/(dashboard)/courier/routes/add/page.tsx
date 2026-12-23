import { redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_ROUTES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { listCentersAction } from '@/app/actions/courier.actions';
import RouteForm from '../route-form';

export const dynamic = 'force-dynamic';

export default async function AddRoutePage() {
  if (!(await checkPermission(COURIER_ROUTES_RESOURCE, 'add'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to add routes.
      </div>
    );
  }

  const centersResult = await listCentersAction(true);
  const centers = centersResult.success ? centersResult.data : [];

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Add New Route</h1>
          <BackButton href="/courier/routes" />
        </div>
        <RouteForm
          route={null}
          centers={centers.map((c) => ({
            id: c.id,
            name: c.name,
            code: c.code,
            lat: c.lat,
            lng: c.lng
          }))}
        />
      </div>
    </div>
  );
}
