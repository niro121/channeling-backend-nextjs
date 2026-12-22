import { formatReportMax } from '@/lib/report-limits';
import { getApprovalRequestsReportUserOptionsAction } from '@/app/actions/reports/approval-requests-report.action';
import ApprovalRequestsReportContent from './approval-requests-report-content';

export const dynamic = 'force-dynamic';

export default async function ApprovalRequestsReportPage() {
  const userOptionsRes = await getApprovalRequestsReportUserOptionsAction();
  const initialUserOptions =
    userOptionsRes.success && userOptionsRes.data ? userOptionsRes.data : [];

  return (
    <ApprovalRequestsReportContent
      initialUserOptions={initialUserOptions}
      capLabel={formatReportMax()}
    />
  );
}
