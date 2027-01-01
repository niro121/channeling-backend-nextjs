import { redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_DRIVERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import {
  listDriverEligibleAuthUsersAction,
  listRoutesAction
} from '@/app/actions/courier.actions';
import DriverForm from '../driver-form';

export const dynamic = 'force-dynamic';

export default async function AddDriverPage() {
  if (!(await checkPermission(COURIER_DRIVERS_RESOURCE, 'add'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to add drivers.
      </div>
    );
  }

  const [eligible, routesResult] = await Promise.all([
    listDriverEligibleAuthUsersAction(),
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
          <h1 className="text-2xl font-bold">Add New Driver</h1>
          <BackButton href="/courier/drivers" />
        </div>
        <DriverForm driver={null} eligibleUsers={eligibleUsers} routes={routes} />
      </div>
    </div>
  );
}
