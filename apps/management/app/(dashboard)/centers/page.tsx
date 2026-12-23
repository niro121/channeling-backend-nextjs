import React, { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CustomDataTable, SearchInput } from '@archmage/ui';
import { checkPermission, checkRouteAccess } from '@/lib/server-permissions';
import { COURIER_CENTERS_RESOURCE } from '@/lib/courier/management-user-group-scope';
import { isCourierConfigured } from '@/lib/courier/config';
import { bulkDeleteCentersAction, getAllCenters } from '@/app/actions/courier.actions';
import { CenterColumns } from './columns';
import FilterSection from './filter-section';
import { CentersToolbarRight } from './centers-toolbar-right';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    keyword?: string;
    active?: string;
  }>;
};

export const dynamic = 'force-dynamic';

export default async function CourierCentersPage({ searchParams }: SearchParams) {
  const canView = await checkRouteAccess('/centers');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  if (!isCourierConfigured()) {
    return (
      <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        Set MANAGEMENT_DATABASE_URL to manage collection centers.
      </div>
    );
  }

  const params = await searchParams;
  const canDelete = await checkPermission(COURIER_CENTERS_RESOURCE, 'delete');
  const { data, totalRecords } = await getAllCenters({
    page: params?.page,
    limit: params?.limit,
    keyword: params?.keyword,
    active: params?.active
  });

  const getBulkDeleteDescription = async (_ids: string[]): Promise<string> => {
    'use server';
    return 'Selected centers will be permanently deleted. Centers used on rides cannot be deleted. Centers only on routes will be removed from those routes.';
  };

  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable
          columns={CenterColumns}
          data={data}
          rowCount={totalRecords}
          heading="Collection centers"
          subHeading="Places drivers collect from. Used when building routes."
          page={params?.page}
          limit={params?.limit}
          haveBulkDelete={canDelete}
          deleteServerAction={canDelete ? bulkDeleteCentersAction : undefined}
          getBulkDeleteDescription={canDelete ? getBulkDeleteDescription : undefined}
          toolbarLeft={
            <div className="flex flex-col gap-3 flex-1 min-w-0 sm:flex-row sm:items-start">
              <div className="relative w-full sm:max-w-sm">
                <SearchInput
                  name="keyword"
                  placeholder="Search by name, code or address"
                  className="pl-8 w-full h-9"
                />
              </div>
              <FilterSection active={params?.active} />
            </div>
          }
          toolbarRight={<CentersToolbarRight />}
        />
      </Suspense>
    </div>
  );
}
