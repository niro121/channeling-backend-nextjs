import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  getDayOffPhExport,
  getDayOffPhFormOptionsAction,
  getDayOffPhRecordsAction
} from '@/app/actions/overtime-actions/overtime-day-off-ph.actions';
import type { DayOffPhRecord } from '@/types/overtime';
import ExtraShiftWorkspace from './extra-shift-workspace';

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

export default async function OvertimeExtraShiftPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/overtime-day-off-ph-shift');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'overtime-day-off-ph-shift.visited',
      entityType: 'OvertimeDayOffPh',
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
    getDayOffPhFormOptionsAction(),
    getDayOffPhRecordsAction({
      ...filters,
      page: params?.page,
      limit: params?.limit ?? process.env.DEFAULT_PER_PAGE
    })
  ]);

  const staffOptions = (optionsRes.data?.staff ?? []).map((staff) => ({
    id: staff.id,
    name: staff.code ? `${staff.code} — ${staff.name}` : staff.name
  }));

  const approverOptions = (optionsRes.data?.approvers ?? []).map(
    (approver) => ({
      id: approver.id,
      name: approver.name
    })
  );

  const records = (
    recordsRes.isError ? [] : (recordsRes.data?.data ?? [])
  ) as DayOffPhRecord[];

  const totalRecords = recordsRes.isError
    ? 0
    : (recordsRes.data?.totalRecords ?? records.length);

  const handleExport = async () => {
    'use server';

    const exportResponse = await getDayOffPhExport({
      staffId: params?.staffId,
      approverId: params?.approverId,
      fromDate: params?.fromDate,
      toDate: params?.toDate,
      status: params?.status
    });

    if (!exportResponse.success || !exportResponse.data?.length) {
      return {
        success: false,
        message: exportResponse.message ?? 'No Day Off / PH shift records found'
      };
    }

    return {
      success: true,
      data: exportResponse.data.map((row) => ({
        formNumber: row.formNumber,
        staffCode: row.staffCode,
        staffName: row.staffName,
        shiftType: row.shiftType,
        roster: row.roster,
        fromAt: row.fromAt,
        toAt: row.toAt,
        shiftStart: row.shiftStart,
        shiftEnd: row.shiftEnd,
        approverName: row.approverName,
        comment: row.comment,
        updatedByName: row.updatedByName,
        updatedAt: row.updatedAt,
        createdByName: row.createdByName,
        createdAt: row.createdAt
      }))
    };
  };

  return (
    <div className="space-y-6">
      <CommonManagerHeader
        title="Day Off / PH Shift"
        description="Log approved day-off and public-holiday shift cover outside standard rosters."
      />

      <ExtraShiftWorkspace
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
