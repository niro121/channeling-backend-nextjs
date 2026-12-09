import { redirect } from 'next/navigation';
import { format } from 'date-fns';
import { getServerSession } from 'next-auth';
import { checkRouteAccess } from '@/lib/server-permissions';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import {
  getOvertimeHubItemsAction,
  getOvertimeHubSummaryAction
} from '@/app/actions/overtime-actions/overtime-hub.actions';
import type { OvertimeHubItem, OvertimeHubSummary } from '@/types/overtime';
import { OvertimeHeaderActions } from './header-actions';
import SectionOtSummary from './section-ot-summary';
import SectionOtRequests from './section-ot-requests';

export default async function OvertimeRequestsPage() {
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

  const [summaryRes, itemsRes] = await Promise.all([
    getOvertimeHubSummaryAction(),
    getOvertimeHubItemsAction({
      status: 'pending',
      limit: process.env.DEFAULT_PAGE_SIZE ?? '100'
    })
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

  const approvedMonthLabel = `Approved (${format(new Date(), 'MMM')})`;

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Overtime"
        description="OT requests, additional duty forms and approvals"
        actions={<OvertimeHeaderActions />}
      />

      <SectionOtSummary
        summary={summary}
        approvedMonthLabel={approvedMonthLabel}
      />

      <SectionOtRequests items={items} totalRecords={totalRecords} />
    </div>
  );
}
