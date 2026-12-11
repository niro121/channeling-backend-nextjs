'use server';

import moment from 'moment';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import { requireReport } from '@/lib/server-permissions';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { getShiftEndDateManualEditReportService } from '@/services/reports/shift-end-date-manual-edit.report.service';
import {
  formatDurationChangeLabel,
  shiftEndChangeTypeLabel,
} from '@/lib/shift-end-date-manual-edit-report';
import type {
  ShiftEndDateManualEditReportExportRow,
  ShiftEndDateManualEditReportQuery,
  ShiftEndDateManualEditReportRow,
} from '@/types/reports/shift-end-date-manual-edit';

export async function getShiftEndDateManualEditReportData(
  query: ShiftEndDateManualEditReportQuery
): Promise<{
  success: boolean;
  data: ShiftEndDateManualEditReportRow[];
  totalRecords: number;
  message?: string;
}> {
  await requireReport('shift-end-date-manual-edit');
  try {
    return await getShiftEndDateManualEditReportService(query);
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to fetch report';
    return { success: false, data: [], totalRecords: 0, message: msg };
  }
}

function dash(value: string | null | undefined): string {
  const s = (value ?? '').trim();
  return s || '—';
}

function formatEndsAt(value: string | null | undefined): string {
  if (!value) return '—';
  const m = moment(value);
  return m.isValid() ? m.format('YYYY-MM-DD HH:mm:ss') : value;
}

export async function exportShiftEndDateManualEditReportData(
  query: ShiftEndDateManualEditReportQuery
): Promise<{ success: boolean; data?: ShiftEndDateManualEditReportExportRow[]; message?: string }> {
  await requireReport('shift-end-date-manual-edit');
  try {
    const result = await getShiftEndDateManualEditReportService(query);
    if (!result.success || !result.data?.length) {
      return { success: false, message: result.message ?? 'No data available' };
    }

    const mapped: ShiftEndDateManualEditReportExportRow[] = result.data.map((r, idx) => ({
      no: String(idx + 1),
      dateTime: moment(r.createdAt).format('YYYY-MM-DD HH:mm:ss'),
      shiftId: dash(r.shiftId),
      cashier: dash(r.cashierUserName ?? r.cashierUserId),
      location: dash(r.locationName),
      shiftStart: r.shiftStartedAt
        ? moment(r.shiftStartedAt).format('YYYY-MM-DD HH:mm:ss')
        : '—',
      oldEnd: formatEndsAt(r.previousEndsAt),
      newEnd: formatEndsAt(r.newEndsAt),
      durationChange: formatDurationChangeLabel(r.durationDeltaMinutes),
      changeType: shiftEndChangeTypeLabel(r.changeType),
      shiftStatus: dash(r.shiftStatusLabel),
      editedBy: dash(r.editedByUserName ?? r.editedByUserId),
      reason: dash(r.reason),
      ipAddress: dash(r.ipAddress),
    }));

    const session = await getServerSession(authOptions);
    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'reports.shift-end-date-manual-edit.exported',
        entityType: 'Report',
        importance: 'medium',
        metadata: {
          fromDateTime: query.fromDateTime ?? '',
          toDateTime: query.toDateTime ?? '',
          editedByUserId: query.editedByUserId ?? '__all__',
          cashierUserId: query.cashierUserId ?? '__all__',
          locationId: query.locationId ?? '__all__',
          changeType: query.changeType ?? '__all__',
          count: mapped.length,
        },
      });
    }

    return { success: true, data: mapped };
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Failed to export';
    return { success: false, message: msg };
  }
}
