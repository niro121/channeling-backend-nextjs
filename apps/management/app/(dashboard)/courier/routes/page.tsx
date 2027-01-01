import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CustomDataTable, SearchInput } from '@archmage/ui';
import { checkPermission, checkRouteAccess } from '@/lib/server-permissions';
import { COURIER_ROUTES_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { bulkDeleteRoutesAction, getAllRoutes } from '@/app/actions/courier.actions';
import { RouteColumns } from './columns';
import FilterSection from './filter-section';
import { RoutesToolbarRight } from './routes-toolbar-right';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    keyword?: string;
    active?: string;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function CourierRoutesPage({ searchParams }: SearchParams) {
  const canView = await checkRouteAccess('/courier/routes');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to manage routes.
      </div>
    );
  }

  const params = await searchParams;
  const canDelete = await checkPermission(COURIER_ROUTES_RESOURCE, 'delete');
  const { data, totalRecords } = await getAllRoutes({
    page: params?.page,
    limit: params?.limit,
    keyword: params?.keyword,
    active: params?.active
  });

  const rows = data.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    active: r.active,
    stopCount: r.stops.length,
    stopNames: r.stops.map((s) => s.center.name),
    rideCount: r._count.rides
  }));

  const getBulkDeleteDescription = async (_ids: string[]): Promise<string> => {
    'use server';
    return 'Selected routes will be permanently deleted. Routes that already have rides cannot be deleted.';
  };

  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable
          columns={RouteColumns}
          data={rows}
          rowCount={totalRecords}
          heading="Routes"
          subHeading="Ordered collection stops for ride assignment."
          page={params?.page}
          limit={params?.limit}
          haveBulkDelete={canDelete}
          deleteServerAction={canDelete ? bulkDeleteRoutesAction : undefined}
          getBulkDeleteDescription={canDelete ? getBulkDeleteDescription : undefined}
          toolbarLeft={
            <div className="flex flex-col gap-3 flex-1 min-w-0 sm:flex-row sm:items-start">
              <div className="relative w-full sm:max-w-sm">
                <SearchInput
                  name="keyword"
                  placeholder="Search by name or code"
                  className="pl-8 w-full h-9"
                />
              </div>
              <FilterSection active={params?.active} />
            </div>
          }
          toolbarRight={<RoutesToolbarRight />}
        />
      </Suspense>
    </div>
  );
}
