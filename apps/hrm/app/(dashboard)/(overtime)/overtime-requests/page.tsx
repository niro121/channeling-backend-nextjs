import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { format } from 'date-fns';
import { getServerSession } from 'next-auth';
import { Card, CardContent, CardHeader, CardTitle } from '@archmage/ui';
import { checkRouteAccess } from '@/lib/server-permissions';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import {
  getOvertimeHubFormOptionsAction,
  getOvertimeHubItemsAction,
  getOvertimeHubSummaryAction
} from '@/app/actions/overtime-actions/overtime-hub.actions';
import type { OvertimeHubItem, OvertimeHubSummary } from '@/types/overtime';
import { OvertimeHeaderActions } from './header-actions';
import OvertimeHubFilterSection from './filter-section';
import SectionOtSummary from './section-ot-summary';
import SectionOtRequests from './section-ot-requests';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    status?: string;
    kind?: string;
    staffId?: string;
    fromDate?: string;
    toDate?: string;
  }>;
};

export default async function OvertimeRequestsPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/overtime-requests');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'overtime-requests.visited',
      entityType: 'OvertimeRequest',
      importance: 'low'
    });
  }

  const params = await searchParams;
  const filters = {
    status: params?.status ?? 'all',
    kind: params?.kind ?? 'all',
    staffId: params?.staffId,
    fromDate: params?.fromDate,
    toDate: params?.toDate
  };

  const [summaryRes, itemsRes, optionsRes] = await Promise.all([
    getOvertimeHubSummaryAction(),
    getOvertimeHubItemsAction({
      ...filters,
      page: params?.page,
      limit: params?.limit ?? process.env.DEFAULT_PER_PAGE
    }),
    getOvertimeHubFormOptionsAction()
  ]);

  const summary: OvertimeHubSummary = summaryRes.data ?? {
    pending: 0,
    approvedMonth: 0,
    totalHours: 0,
    costLabel: '—'
  };

  const items = (
    itemsRes.isError ? [] : (itemsRes.data?.data ?? [])
  ) as OvertimeHubItem[];

  const totalRecords = itemsRes.isError
    ? 0
    : (itemsRes.data?.totalRecords ?? items.length);

  const staffOptions = (optionsRes.data?.staff ?? []).map((staff) => ({
    id: staff.id,
    name: staff.code ? `${staff.code} — ${staff.name}` : staff.name
  }));

  const approvedMonthLabel = `Approved (${format(new Date(), 'MMM')})`;

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Overtime"
        description="Confirm roster overtime hours from Extra Duty, Night, and Overnight."
        actions={<OvertimeHeaderActions />}
      />

      <SectionOtSummary
        summary={summary}
        approvedMonthLabel={approvedMonthLabel}
      />

      <Card className="rounded-lg border border-border shadow-sm">
        <CardHeader className="space-y-1.5">
          <CardTitle className="text-lg font-semibold">Search requests</CardTitle>
        </CardHeader>
        <CardContent>
          <Suspense
            fallback={
              <div className="h-10 text-sm text-muted-foreground">
                Loading filters...
              </div>
            }
          >
            <OvertimeHubFilterSection
              staffOptions={staffOptions}
              status={filters.status}
              kind={filters.kind}
              staffId={filters.staffId}
              fromDate={filters.fromDate}
              toDate={filters.toDate}
            />
          </Suspense>
        </CardContent>
      </Card>

      <SectionOtRequests
        items={items}
        totalRecords={totalRecords}
        page={params?.page}
      />
    </div>
  );
}
