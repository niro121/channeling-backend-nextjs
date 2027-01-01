import { Suspense } from 'react';
import { CustomDataTable } from '@archmage/ui';
import { getManagementFeatures } from '@/lib/management-access';
import { reportsFor } from '@/lib/report-privileges';
import { reportColumns } from './columns';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const reports = reportsFor(await getManagementFeatures()).map(({ allowed: _allowed, ...report }) => report);
  if (!reports.length) {
    return <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No reports are assigned to your group.</div>;
  }
  return (
    <div className="overflow-hidden">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
        <CustomDataTable columns={reportColumns} data={reports} rowCount={reports.length} heading="Reports" subHeading="Choose a report to run." haveBulkDelete={false} showPagination={false} />
      </Suspense>
    </div>
  );
}
