import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CustomDataTable, SearchInput } from '@archmage/ui';
import { checkRouteAccess } from '@/lib/server-permissions';
import { isCourierConfigured } from '@/lib/courier/config';
import { getAllRides, listDriversAction } from '@/app/actions/courier.actions';
import { RideColumns } from './columns';
import FilterSection from './filter-section';
import { RidesToolbarRight } from './rides-toolbar-right';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    keyword?: string;
    status?: string;
    driverId?: string;
  }>;
};

export const dynamic = 'force-dynamic';

function fmt(d: Date | null | undefined) {
  if (!d) return null;
  return d.toLocaleString();
}

export default async function CourierRidesPage({ searchParams }: SearchParams) {
  const canView = await checkRouteAccess('/courier/rides');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to manage rides.
      </div>
    );
  }

  const params = await searchParams;
  const [ridesResult, driversResult] = await Promise.all([
    getAllRides({
      page: params?.page,
      limit: params?.limit,
      keyword: params?.keyword,
      status: params?.status,
      driverId: params?.driverId
    }),
    listDriversAction(false)
  ]);

  const rows = ridesResult.data.map((r) => ({
    id: r.id,
    code: r.code,
    status: r.status,
    routeName: r.route.name,
    driverName: r.driver.displayName,
    stopCount: r.stops.length,
    collectedCount: r.stops.filter((s) => s.status === 'COLLECTED').length,
    scheduledAt: fmt(r.scheduledAt)
  }));

  const drivers =
    driversResult.success
      ? driversResult.data.map((d) => ({ id: d.id, name: d.displayName }))
      : [];

  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable
          columns={RideColumns}
          data={rows}
          rowCount={ridesResult.totalRecords}
          heading="Rides"
          subHeading="Assign routes to drivers and track stop collection from the Expo app."
          page={params?.page}
          limit={params?.limit}
          haveBulkDelete={false}
          toolbarLeft={
            <div className="flex flex-col gap-3 flex-1 min-w-0">
              <div className="relative w-full sm:max-w-sm">
                <SearchInput
                  name="keyword"
                  placeholder="Search by code, route or driver"
                  className="pl-8 w-full h-9"
                />
              </div>
              <FilterSection
                status={params?.status}
                driverId={params?.driverId}
                drivers={drivers}
              />
            </div>
          }
          toolbarRight={<RidesToolbarRight />}
        />
      </Suspense>
    </div>
  );
}
