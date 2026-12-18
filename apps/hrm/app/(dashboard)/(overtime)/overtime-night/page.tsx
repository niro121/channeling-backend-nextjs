import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  getNightOtExport,
  getNightOtFormOptionsAction,
  getNightOtRecordsAction
} from '@/app/actions/overtime-actions/overtime-night.actions';
import {
  ROSTER_OT_REVIEW_ROUTES,
  type NightOtRecord
} from '@/types/overtime';
import NightOtWorkspace from './night-ot-workspace';

type SearchParams = {
  searchParams?: Promise<{
    page?: string;
    limit?: string;
    staffId?: string;
    approverId?: string;
    fromDate?: string;
    toDate?: string;
    status?: string;
  }>;
};

export default async function OvertimeNightPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess(ROSTER_OT_REVIEW_ROUTES.night_ot);
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'overtime-night.visited',
      entityType: 'OvertimeNight',
      importance: 'low'
    });
  }

  const params = await searchParams;
  const filters = {
    staffId: params?.staffId,
    approverId: params?.approverId,
    fromDate: params?.fromDate,
    toDate: params?.toDate,
    status: params?.status
  };

  const [optionsRes, recordsRes] = await Promise.all([
    getNightOtFormOptionsAction(),
    getNightOtRecordsAction({
      ...filters,
      page: params?.page,
      limit: params?.limit ?? process.env.DEFAULT_PER_PAGE
    })
  ]);

  const staffOptions = (optionsRes.data?.staff ?? []).map((staff) => ({
    id: staff.id,
    name: staff.code ? `${staff.code} — ${staff.name}` : staff.name
  }));
  const approverOptions = (optionsRes.data?.approvers ?? []).map((approver) => ({
    id: approver.id,
    name: approver.name
  }));
  const records = (
    recordsRes.isError ? [] : (recordsRes.data?.data ?? [])
  ) as NightOtRecord[];
  const totalRecords = recordsRes.isError
    ? 0
    : (recordsRes.data?.totalRecords ?? records.length);

  const handleExport = async () => {
    'use server';
    const exportResponse = await getNightOtExport(filters);
    if (!exportResponse.success || !exportResponse.data?.length) {
      return {
        success: false,
        message: exportResponse.message ?? 'No night OT records found'
      };
    }
    return {
      success: true,
      data: exportResponse.data.map((row) => ({
        formNumber: row.formNumber,
        staffCode: row.staffCode,
        staffName: row.staffName,
        shiftDate: row.shiftDate,
        shiftLabel: row.shiftLabel,
        hours: row.hours,
        status: row.status,
        approverName: row.approverName,
        comment: row.comment
      }))
    };
  };

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Night OT"
        description="Confirm the night OT hours already allocated on a night shift."
      />
      <NightOtWorkspace
        records={records}
        totalRecords={totalRecords}
        page={params?.page}
        staffOptions={staffOptions}
        approverOptions={approverOptions}
        filters={filters}
        onExport={handleExport}
      />
    </div>
  );
}
