import { notFound } from 'next/navigation';
import { BackButton } from '@archmage/ui';
import { getManagementFeatures } from '@/lib/management-access';
import { getPackageAction } from '@/app/actions/packages.actions';
import PackageForm from '../../package-form';

export const dynamic = 'force-dynamic';

export default async function EditPackagePage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getManagementFeatures()).packages.edit) {
    return (
      <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        You don&apos;t have access to edit packages. Ask an admin for the Management Packages privilege.
      </div>
    );
  }
  const result = await getPackageAction((await params).id);
  if (!result.success) notFound();

  return (
    <div className="w-full py-6">
      <div className="mb-6 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Edit Package</h1>
        <BackButton href="/packages" />
      </div>
      <PackageForm data={result.data} />
    </div>
  );
}
