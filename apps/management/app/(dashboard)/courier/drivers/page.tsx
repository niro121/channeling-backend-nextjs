import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CustomDataTable, SearchInput } from '@archmage/ui';
import { checkPermission, checkRouteAccess } from '@/lib/server-permissions';
import { COURIER_DRIVERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { bulkDeleteDriversAction, getAllDrivers } from '@/app/actions/courier.actions';
import { DriverColumns } from './columns';
import FilterSection from './filter-section';
import { DriversToolbarRight } from './drivers-toolbar-right';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    keyword?: string;
    active?: string;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function CourierDriversPage({ searchParams }: SearchParams) {
  const canView = await checkRouteAccess('/courier/drivers');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to manage drivers.
      </div>
    );
  }

  const params = await searchParams;
  const canDelete = await checkPermission(COURIER_DRIVERS_RESOURCE, 'delete');
  const { data, totalRecords } = await getAllDrivers({
    page: params?.page,
    limit: params?.limit,
    keyword: params?.keyword,
    active: params?.active
  });

  const rows = data.map((d) => ({
    id: d.id,
    displayName: d.displayName,
    email: d.authUser.email,
    phone: d.authUser.phone,
    plateNo: d.vehicle?.plateNo ?? null,
    status: d.status,
    active: d.active,
    rideCount: d._count.rides
  }));

  const getBulkDeleteDescription = async (_ids: string[]): Promise<string> => {
    'use server';
    return 'Selected drivers will be permanently deleted. Drivers that already have rides cannot be deleted.';
  };

  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable
          columns={DriverColumns}
          data={rows}
          rowCount={totalRecords}
          heading="Drivers"
          subHeading="Auth users (with courier-driver privilege) and vehicles for the Expo app."
          page={params?.page}
          limit={params?.limit}
          haveBulkDelete={canDelete}
          deleteServerAction={canDelete ? bulkDeleteDriversAction : undefined}
          getBulkDeleteDescription={canDelete ? getBulkDeleteDescription : undefined}
          toolbarLeft={
            <div className="flex flex-col gap-3 flex-1 min-w-0 sm:flex-row sm:items-start">
              <div className="relative w-full sm:max-w-sm">
                <SearchInput
                  name="keyword"
                  placeholder="Search by name, email, phone or plate"
                  className="pl-8 w-full h-9"
                />
              </div>
              <FilterSection active={params?.active} />
            </div>
          }
          toolbarRight={<DriversToolbarRight />}
        />
      </Suspense>
    </div>
  );
}
