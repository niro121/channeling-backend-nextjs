import React, { Suspense } from 'react';
import { CustomDataTable, SearchInput } from '@archmage/ui';
import { getManagementFeatures } from '@/lib/management-access';
import { getAllPackages } from '@/app/actions/packages.actions';
import { PackageColumns } from './columns';
import FilterSection from './filter-section';

type SearchParams = {
  searchParams?: Promise<{ page?: string; limit?: string; keyword?: string; wellness?: string; buyer?: string; listed?: string; focus?: string }>;
};

export const dynamic = 'force-dynamic';

export default async function PackagesPage({ searchParams }: SearchParams) {
  const { packages } = await getManagementFeatures();
  if (!packages.view) {
    return (
      <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        You don&apos;t have access to packages. Ask an admin for the Management Packages privilege.
      </div>
    );
  }

  const params = (await searchParams) ?? {};
  const { success, message, data, totalRecords } = await getAllPackages(params);
  if (!success) return <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">{message}</div>;

  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable
          columns={PackageColumns}
          data={data}
          rowCount={totalRecords}
          heading="Packages"
          subHeading="Read from Altrumo. Star the ones to focus on, and set who buys each one."
          page={params.page}
          limit={params.limit}
          haveBulkDelete={false}
          toolbarLeft={
            <div className="flex min-w-0 flex-1 flex-col gap-3">
              <div className="relative w-full sm:max-w-sm">
                <SearchInput name="keyword" placeholder="Search by name or code" className="pl-8 w-full h-9" />
              </div>
              <FilterSection wellness={params.wellness} buyer={params.buyer} listed={params.listed} focus={params.focus} />
            </div>
          }
        />
      </Suspense>
    </div>
  );
}
