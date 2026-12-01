import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  ensureStaffCategoriesMigratedAction,
  getStaffCategoryListAction
} from '@/app/actions/hr-admin-actions/staff-category.actions';
import StaffCategoryWorkspace from './staff-category-workspace';

type SearchParams = {
  searchParams?: Promise<{
    id?: string;
  }>;
};

export default async function StaffCategoriesPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/staff-categories');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'staff-categories.visited',
      entityType: 'StaffCategory',
      importance: 'low'
    });
  }

  await ensureStaffCategoriesMigratedAction();

  const listRes = await getStaffCategoryListAction();
  const records = listRes.isError ? [] : (listRes.data ?? []);

  const params = await searchParams;
  const defaultSelected =
    params?.id && records.some((r) => r.id === params.id)
      ? params.id
      : (records[0]?.id ?? null);

  return (
    <StaffCategoryWorkspace
      initialRecords={records}
      initialSelectedId={defaultSelected}
    />
  );
}
