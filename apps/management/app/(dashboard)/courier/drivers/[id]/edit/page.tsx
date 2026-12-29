import { notFound, redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_DRIVERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import {
  getDriverAction,
  listDriverEligibleAuthUsersAction,
  listRoutesAction
} from '@/app/actions/courier.actions';
import DriverForm from '../../driver-form';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditDriverPage({ params }: PageProps) {
  if (!(await checkPermission(COURIER_DRIVERS_RESOURCE, 'edit'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to edit drivers.
      </div>
    );
  }

  const { id } = await params;
  const result = await getDriverAction(id);
  if (!result.success || !result.data) {
    notFound();
  }

  const driver = result.data;
  const [eligible, routesResult] = await Promise.all([
    listDriverEligibleAuthUsersAction(driver.authUserId),
    listRoutesAction(true)
  ]);
  const eligibleUsers = eligible.success ? eligible.data : [];
  const routes = routesResult.success
    ? routesResult.data.map((r) => ({ id: r.id, name: r.name, code: r.code }))
    : [];

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Edit Driver</h1>
          <BackButton href="/courier/drivers" />
        </div>
        <DriverForm
          driver={{
            id: driver.id,
            authUserId: driver.authUserId,
            displayName: driver.displayName,
            licenseNo: driver.licenseNo,
            plateNo: driver.vehicle?.plateNo ?? null,
            vehicleLabel: driver.vehicle?.label ?? null,
            vehicleType: driver.vehicle?.type ?? null,
            active: driver.active,
            routeIds: 'routeIds' in driver && Array.isArray(driver.routeIds) ? driver.routeIds : []
          }}
          eligibleUsers={eligibleUsers}
          routes={routes}
        />
      </div>
    </div>
  );
}
