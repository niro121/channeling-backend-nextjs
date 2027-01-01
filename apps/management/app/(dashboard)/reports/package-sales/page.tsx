import { Suspense } from 'react';
import { getManagementFeatures } from '@/lib/management-access';
import { colomboToday, firstDay, monthOf } from '@/lib/collection-reports/days';
import { loadPackages } from '@/lib/packages/packages.service';
import { fetchServerSession } from '@/lib/session';
import PackageSalesReportContent from './package-sales-report-content';

export const dynamic = 'force-dynamic';

export default async function PackageSalesReportPage() {
  if (!(await getManagementFeatures()).reports.packageSales) {
    return (
      <div className="w-full rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
        You don&apos;t have access to this report. Ask an admin for the Package Day Sales Report privilege.
      </div>
    );
  }
  const [session, { byName }] = await Promise.all([fetchServerSession(), loadPackages()]);
  const today = colomboToday();
  return (
    <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading…</div>}>
      <PackageSalesReportContent currentUserName={session?.user?.name ?? '—'} packageNames={[...byName.keys()]} today={today} monthStart={firstDay(monthOf(today))} />
    </Suspense>
  );
}
