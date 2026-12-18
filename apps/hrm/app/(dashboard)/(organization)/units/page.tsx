import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  getLinkedDepartmentOptionsAction,
  getUnitListAction
} from '@/app/actions/organization-actions/unit.actions';
import { UNIT_STATUS_OPTIONS } from '@/types/unit';
import UnitWorkspace from './unit-workspace';
import type { UnitListFilters } from './section-unit-filters';

type SearchParams = {
  searchParams?: Promise<{
    id?: string;
    search?: string;
    departmentId?: string;
    status?: string;
  }>;
};

export default async function UnitsPage({ searchParams }: SearchParams) {
  const canView = await checkRouteAccess('/units');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'organizations.units.visited',
      entityType: 'Unit',
      importance: 'low'
    });
  }

  const [listRes, departmentsRes] = await Promise.all([
    getUnitListAction(),
    getLinkedDepartmentOptionsAction()
  ]);
  const records = listRes.isError ? [] : (listRes.data ?? []);
  const departmentOptions = departmentsRes.isError
    ? []
    : (departmentsRes.data ?? []);

  const params = await searchParams;
  const departmentIds = new Set(departmentOptions.map((dept) => dept.id));
  const statusIds = new Set(UNIT_STATUS_OPTIONS.map((opt) => opt.id as string));

  const initialFilters: UnitListFilters = {
    search: params?.search?.trim() || undefined,
    departmentId:
      params?.departmentId && departmentIds.has(params.departmentId)
        ? params.departmentId
        : undefined,
    status:
      params?.status && statusIds.has(params.status) ? params.status : undefined
  };

  const defaultSelected =
    params?.id && records.some((r) => r.id === params.id)
      ? params.id
      : (records[0]?.id ?? null);

  return (
    <UnitWorkspace
      initialRecords={records}
      departmentOptions={departmentOptions}
      initialSelectedId={defaultSelected}
      initialFilters={initialFilters}
    />
  );
}
