import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  getTimeframePolicyAction,
  listTimeframePolicyChangesAction
} from '@/app/actions/settings-actions/timeframe-policy.actions';
import { emptyTimeframePolicyUiRecord } from '@/types/timeframe-policy';
import TimeframePolicyWorkspace from './timeframe-policy-workspace';

export default async function TimeframePolicyPage() {
  const canView = await checkRouteAccess('/timeframe-policy');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'timeframe-policy.visited',
      entityType: 'HrmTimeframePolicy',
      importance: 'low'
    });
  }

  const [policyResult, historyResult] = await Promise.all([
    getTimeframePolicyAction(),
    listTimeframePolicyChangesAction({ limit: 10 })
  ]);

  return (
    <TimeframePolicyWorkspace
      initialPolicy={policyResult.data ?? emptyTimeframePolicyUiRecord()}
      initialHistory={historyResult.data ?? []}
    />
  );
}
