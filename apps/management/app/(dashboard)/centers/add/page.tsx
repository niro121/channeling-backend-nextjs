import { redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_CENTERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import CenterForm from '../center-form';

export const dynamic = 'force-dynamic';

export default async function AddCenterPage() {
  if (!(await checkPermission(COURIER_CENTERS_RESOURCE, 'add'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to add centers.
      </div>
    );
  }

  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Add New Center</h1>
          <BackButton href="/centers" />
        </div>
        <CenterForm center={null} />
      </div>
    </div>
  );
}
