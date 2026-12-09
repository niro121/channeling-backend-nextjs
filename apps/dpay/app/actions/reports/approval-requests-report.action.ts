'use server';

import { format } from 'date-fns';
import { authPrisma } from '@archmage/db-auth';
import { requireReport } from '@/lib/server-permissions';
import { fetchServerSession } from '@/lib/session';
import { logActivityNonBlocking } from '@/lib/activity-log';
import { formatLkr } from '@/lib/patient-bills/calculations';
import { getApprovalRequestsReport } from '@/services/reports/get-approval-requests-report.service';
import type {
  ApprovalRequestsReportExportRow,
  ApprovalRequestsReportQuery,
  ApprovalRequestsReportResult,
} from '@/types/approval-requests-report';

function dash(value: string | null | undefined): string {
  const s = (value ?? '').trim();
  return s || '—';
}

function formatDateTime(value: Date | null | undefined): string {
  return value ? format(value, 'yyyy-MM-dd HH:mm:ss') : '—';
}

export async function getApprovalRequestsReportData(
  query: ApprovalRequestsReportQuery
): Promise<ApprovalRequestsReportResult> {
  await requireReport('approval-requests');
  try {
    return await getApprovalRequestsReport(query);
  } catch (error: unknown) {
    console.error('getApprovalRequestsReportData error', error);
    return {
      success: false,
      data: [],
      totalRecords: 0,
      message: error instanceof Error ? error.message : 'Failed to fetch approval requests report',
    };
  }
}

export async function exportApprovalRequestsReportData(
  query: ApprovalRequestsReportQuery
): Promise<{ success: boolean; data?: ApprovalRequestsReportExportRow[]; message?: string }> {
  await requireReport('approval-requests');
  try {
    const result = await getApprovalRequestsReport(query);
    if (!result.success || !result.data.length) {
      return { success: false, message: result.message ?? 'No data available' };
    }

    const mapped: ApprovalRequestsReportExportRow[] = result.data.map((row, index) => ({
      no: String(index + 1),
      requestedAt: formatDateTime(row.requestedAt),
      type: row.typeLabel,
      paymentMode: dash(row.paymentMode),
      details: [row.details, row.detailsSub].filter(Boolean).join(' — '),
      amount: row.amount != null ? formatLkr(row.amount) : '—',
      requestedBy: dash(row.requestedByName),
      status: row.statusLabel,
      approvedBy: dash(row.approvedByName),
      approvedAt: formatDateTime(row.approvedAt),
      rejectedBy: dash(row.rejectedByName),
      rejectedAt: formatDateTime(row.rejectedAt),
      withdrawnAt: formatDateTime(row.withdrawnAt),
      completedAt: formatDateTime(row.completedAt),
      completedReference: dash(row.completedReference),
      remarks: dash(row.remarks),
      rejectReason: dash(row.rejectReason),
    }));

    const session = await fetchServerSession();
    if (session?.user?.id) {
      logActivityNonBlocking({
        userId: session.user.id,
        action: 'reports.approval-requests.exported',
        entityType: 'Report',
        importance: 'medium',
        metadata: {
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          dateField: query.dateField ?? 'requested',
          type: query.type ?? '__all__',
          status: query.status ?? '__all__',
          requestedById: query.requestedById ?? '__all__',
          decidedById: query.decidedById ?? '__all__',
          count: result.data.length,
        },
      });
    }

    return { success: true, data: mapped };
  } catch (error: unknown) {
    console.error('exportApprovalRequestsReportData error', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to export',
    };
  }
}

/** Users for the "Requested by" and "Decided by" filters. Gated by this report's own permission. */
export async function getApprovalRequestsReportUserOptionsAction(): Promise<{
  success: boolean;
  data?: Array<{ id: string; name: string }>;
  message?: string;
}> {
  await requireReport('approval-requests');
  try {
    const users = await authPrisma.user.findMany({
      where: { status: 1 },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
      take: 500,
    });

    return {
      success: true,
      data: users.map((user) => ({
        id: user.id,
        name: user.name?.trim() || user.id,
      })),
    };
  } catch (error: unknown) {
    console.error('getApprovalRequestsReportUserOptionsAction error', error);
    return {
      success: false,
      message: error instanceof Error ? error.message : 'Failed to load users',
    };
  }
}
