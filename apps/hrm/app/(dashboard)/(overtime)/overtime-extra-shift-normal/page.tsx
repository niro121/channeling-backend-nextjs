import { redirect } from 'next/navigation';
import { getServerSession } from 'next-auth';
import { CommonManagerHeader } from '@/components/common/common-manager-header';
import { authOptions } from '@/lib/auth';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { checkRouteAccess } from '@/lib/server-permissions';
import {
  getExtraShiftNormalExport,
  getExtraShiftNormalFormOptionsAction,
  getExtraShiftNormalRecordsAction
} from '@/app/actions/overtime-actions/overtime-extra-shift-normal.actions';
import type { ExtraShiftNormalRecord } from '@/types/overtime';
import ExtraShiftNormalWorkspace from './extra-shift-normal-workspace';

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

export default async function OvertimeExtraShiftNormalPage({
  searchParams
}: SearchParams) {
  const canView = await checkRouteAccess('/overtime-extra-shift-normal');
  if (!canView) {
    redirect('/unauthorized-access');
  }

  const session = await getServerSession(authOptions);
  if (session?.user?.id) {
    logActivityNonBlocking({
      userId: session.user.id,
      action: 'overtime-extra-shift-normal.visited',
      entityType: 'OvertimeExtraShiftNormal',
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
    getExtraShiftNormalFormOptionsAction(),
    getExtraShiftNormalRecordsAction({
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
  ) as ExtraShiftNormalRecord[];

  const totalRecords = recordsRes.isError
    ? 0
    : (recordsRes.data?.totalRecords ?? records.length);

  const handleExport = async () => {
    'use server';

    const exportResponse = await getExtraShiftNormalExport({
      staffId: params?.staffId,
      approverId: params?.approverId,
      fromDate: params?.fromDate,
      toDate: params?.toDate,
      status: params?.status
    });

    if (!exportResponse.success || !exportResponse.data?.length) {
      return {
        success: false,
        message: exportResponse.message ?? 'No extra shift records found'
      };
    }

    return {
      success: true,
      data: exportResponse.data.map((row) => ({
        formNumber: row.formNumber,
        staffCode: row.staffCode,
        staffName: row.staffName,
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
        title="Extra Shift Normal"
        description="Assign an additional shift outside the staff member's roster."
      />

      <ExtraShiftNormalWorkspace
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
