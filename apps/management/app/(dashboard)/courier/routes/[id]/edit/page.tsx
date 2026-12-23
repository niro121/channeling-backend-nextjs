import { notFound, redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_ROUTES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { getRouteAction, listCentersAction } from '@/app/actions/courier.actions';
import RouteForm from '../../route-form';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditRoutePage({ params }: PageProps) {
  if (!(await checkPermission(COURIER_ROUTES_RESOURCE, 'edit'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to edit routes.
      </div>
    );
  }

  const { id } = await params;
  const [result, centersResult] = await Promise.all([
    getRouteAction(id),
    listCentersAction(false)
  ]);

  if (!result.success || !result.data) {
    notFound();
  }

  const route = result.data;
  const centers = centersResult.success ? centersResult.data : [];

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Edit Route</h1>
          <BackButton href="/courier/routes" />
        </div>
        <RouteForm
          route={{
            id: route.id,
            name: route.name,
            code: route.code,
            active: route.active,
            centerIds: route.stops.map((s) => s.centerId)
          }}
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
