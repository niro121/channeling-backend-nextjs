import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  ensureStaffSpecialityCategoriesMigratedAction,
  getStaffSpecialityCategoryListAction,
  getStaffSpecialityCategoryOptionsAction
} from '@/app/actions/hr-admin-actions/staff-speciality-category.actions';
import { getStaffSpecialityListAction } from '@/app/actions/hr-admin-actions/staff-speciality.actions';
import type { StaffSpecialityWorkspaceTab } from '@/types/staff-speciality-category';
import StaffSpecialityWorkspace from './staff-speciality-workspace';

type SearchParams = {
  searchParams?: Promise<{
    id?: string;
    tab?: string;
    categoryId?: string;
  }>;
};

function parseTab(value?: string): StaffSpecialityWorkspaceTab {
  return value === 'categories' ? 'categories' : 'specialities';
}

export default async function StaffSpecialitiesPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/staff-specialities');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'staff-specialities.visited',
      entityType: 'StaffSpeciality',
      importance: 'low'
    });
  }

  await ensureStaffSpecialityCategoriesMigratedAction();

  const [categoryListRes, specialityListRes, categoryOptionsRes] =
    await Promise.all([
      getStaffSpecialityCategoryListAction(),
      getStaffSpecialityListAction(),
      getStaffSpecialityCategoryOptionsAction({ activeOnly: true })
    ]);

  const categoryRecords = categoryListRes.isError
    ? []
    : (categoryListRes.data ?? []);
  const specialityRecords = specialityListRes.isError
    ? []
    : (specialityListRes.data ?? []);
  const categoryOptions = categoryOptionsRes.isError
    ? []
    : (categoryOptionsRes.data ?? []);

  const params = await searchParams;
  const initialTab = parseTab(params?.tab);

  const defaultSelectedCategory =
    params?.categoryId &&
    categoryRecords.some((row) => row.id === params.categoryId)
      ? params.categoryId
      : (categoryRecords[0]?.id ?? null);

  const defaultSelectedSpeciality =
    params?.id && specialityRecords.some((row) => row.id === params.id)
      ? params.id
      : (specialityRecords[0]?.id ?? null);

  return (
    <StaffSpecialityWorkspace
      initialTab={initialTab}
      initialCategoryRecords={categoryRecords}
      initialSelectedCategoryId={defaultSelectedCategory}
      initialSpecialityRecords={specialityRecords}
      initialSelectedSpecialityId={defaultSelectedSpeciality}
      initialCategoryOptions={categoryOptions}
    />
  );
}
