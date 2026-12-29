import { notFound, redirect } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { checkPermission } from '@/lib/server-permissions';
import { COURIER_CENTERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { getCenterAction } from '@/app/actions/courier.actions';
import CenterForm from '../../center-form';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ id: string }>;
};

export default async function EditCenterPage({ params }: PageProps) {
  if (!(await checkPermission(COURIER_CENTERS_RESOURCE, 'edit'))) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to edit centers.
      </div>
    );
  }

  const { id } = await params;
  const result = await getCenterAction(id);
  if (!result.success || !result.data) {
    notFound();
  }

  const center = result.data;
  return (
    <div className="w-full py-6">
      <div className="w-full">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-2xl font-bold">Edit Center</h1>
          <BackButton href="/centers" />
        </div>
        <CenterForm
          center={{
            id: center.id,
            name: center.name,
            code: center.code,
            address: center.address,
            lat: center.lat,
            lng: center.lng,
            radiusMeters: center.radiusMeters,
            active: center.active
          }}
        />
      </div>
    </div>
  );
}
