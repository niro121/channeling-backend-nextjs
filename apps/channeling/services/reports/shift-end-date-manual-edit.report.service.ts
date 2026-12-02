'use server';

import prisma from '@/lib/prisma';
import { getInclusiveDaySpan, getReportMaxRangeDays, getReportMaxRecords } from '@/lib/report-limits';
import { parseReportDateTime } from '@/lib/parse-report-datetime';
import { formatUserDisplayName } from '@/lib/helpers/user-display.helper';
import { SHIFT_STATUS } from '@/types/shift';
import type {
  ShiftEndDateManualEditChangeType,
  ShiftEndDateManualEditReportQuery,
  ShiftEndDateManualEditReportRow,
} from '@/types/reports/shift-end-date-manual-edit';

const MAX_RECORDS = getReportMaxRecords('shift_end_date_manual_edit', 10000);
const MAX_RANGE_DAYS = getReportMaxRangeDays('shift_end_date_manual_edit', 62);

const ACTION = 'shift.ends_at_changed';

const SHIFT_STATUS_LABELS: Record<number, string> = {
  [SHIFT_STATUS.PAUSED]: 'Paused',
  [SHIFT_STATUS.ACTIVE]: 'Active',
  [SHIFT_STATUS.HANDOVER_PENDING]: 'Handover pending',
  [SHIFT_STATUS.ENDED]: 'Ended',
};

function createdAtFilter(
  query: ShiftEndDateManualEditReportQuery
): { ok: true; createdAt?: { gte?: Date; lte?: Date } } | { ok: false; message: string } {
  const fromRaw = (query.fromDateTime ?? '').trim();
  const toRaw = (query.toDateTime ?? '').trim();
  if (!fromRaw && !toRaw) return { ok: true };

  const from = fromRaw ? parseReportDateTime(fromRaw, false) : null;
  const to = toRaw ? parseReportDateTime(toRaw, true) : null;
  if (fromRaw && !from) return { ok: false, message: 'From date is invalid.' };
  if (toRaw && !to) return { ok: false, message: 'To date is invalid.' };
  if (from && to && from.getTime() > to.getTime()) {
    return { ok: false, message: 'From date must be before or equal to to date.' };
  }
  if (from && to && getInclusiveDaySpan(from, to) > MAX_RANGE_DAYS) {
    return {
      ok: false,
      message: `Date range is too large. Please select ${MAX_RANGE_DAYS} days or less.`,
    };
  }

  return {
    ok: true,
    createdAt: {
      ...(from ? { gte: from } : {}),
      ...(to ? { lte: to } : {}),
    },
  };
}

function asIsoString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return null;
}

function changeTypeFromEnds(
  previousEndsAt: string | null,
  newEndsAt: string | null
): ShiftEndDateManualEditChangeType {
  if (!previousEndsAt || !newEndsAt) return 'unchanged';
  const prev = new Date(previousEndsAt).getTime();
  const next = new Date(newEndsAt).getTime();
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return 'unchanged';
  if (next > prev) return 'extended';
  if (next < prev) return 'shortened';
  return 'unchanged';
}

function durationDeltaMinutes(
  previousEndsAt: string | null,
  newEndsAt: string | null
): number | null {
  if (!previousEndsAt || !newEndsAt) return null;
  const prev = new Date(previousEndsAt).getTime();
  const next = new Date(newEndsAt).getTime();
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return null;
  return Math.round((next - prev) / 60000);
}

export async function getShiftEndDateManualEditReportService(
  query: ShiftEndDateManualEditReportQuery
): Promise<{
  success: boolean;
  data: ShiftEndDateManualEditReportRow[];
  totalRecords: number;
  message?: string;
}> {
  const dateFilter = createdAtFilter(query);
  if (!dateFilter.ok) {
    return { success: false, data: [], totalRecords: 0, message: dateFilter.message };
  }

  const where: Record<string, unknown> = {
    action: ACTION,
    ...(dateFilter.createdAt ? { createdAt: dateFilter.createdAt } : {}),
  };

  const editedByUserId = (query.editedByUserId ?? '__all__').trim();
  if (editedByUserId && editedByUserId !== '__all__') {
    where.userId = editedByUserId;
  }

  const logs = await prisma.activityLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: MAX_RECORDS + 1,
    include: { user: { select: { name: true, staff: { select: { code: true } } } } },
  });

  const hasMore = logs.length > MAX_RECORDS;
  const sliced = hasMore ? logs.slice(0, MAX_RECORDS) : logs;

  const shiftIds = Array.from(
    new Set(
      sliced
        .map((log) => (typeof log.entityId === 'string' ? log.entityId : null))
        .filter((id): id is string => Boolean(id))
    )
  );

  const cashierIdsFromMeta = Array.from(
    new Set(
      sliced
        .map((log) => {
          const md = (log.metadata ?? null) as Record<string, unknown> | null;
          return typeof md?.cashierUserId === 'string' ? md.cashierUserId : null;
        })
        .filter((id): id is string => Boolean(id))
    )
  );

  const [shifts, cashierUsers] = await Promise.all([
    shiftIds.length
      ? prisma.shift.findMany({
          where: { id: { in: shiftIds } },
          select: {
            id: true,
            userId: true,
            startedAt: true,
            locationId: true,
            location: { select: { id: true, name: true } },
          },
        })
      : Promise.resolve([]),
    cashierIdsFromMeta.length
      ? prisma.user.findMany({
          where: { id: { in: cashierIdsFromMeta } },
          select: { id: true, name: true, staff: { select: { code: true } } },
        })
      : Promise.resolve([]),
  ]);

  const shiftById = new Map(shifts.map((s) => [s.id, s]));
  const cashierById = new Map(cashierUsers.map((u) => [u.id, u]));

  const cashierUserIdFilter = (query.cashierUserId ?? '__all__').trim();
  const locationIdFilter = (query.locationId ?? '__all__').trim();
  const changeTypeFilter = (query.changeType ?? '__all__').trim();

  const data: ShiftEndDateManualEditReportRow[] = sliced
    .map((log) => {
      const md = (log.metadata ?? null) as Record<string, unknown> | null;
      const previousEndsAt = asIsoString(md?.previousEndsAt);
      const newEndsAt = asIsoString(md?.newEndsAt);
      const reason = typeof md?.reason === 'string' ? md.reason : '';
      const cashierUserId =
        typeof md?.cashierUserId === 'string'
          ? md.cashierUserId
          : shiftById.get(log.entityId ?? '')?.userId ?? null;
      const shiftStatusRaw = md?.shiftStatus;
      const shiftStatus =
        typeof shiftStatusRaw === 'number'
          ? shiftStatusRaw
          : typeof shiftStatusRaw === 'string' && shiftStatusRaw.trim() !== '' && !Number.isNaN(Number(shiftStatusRaw))
            ? Number(shiftStatusRaw)
            : null;
      const shift = log.entityId ? shiftById.get(log.entityId) : undefined;
      const cashier = cashierUserId ? cashierById.get(cashierUserId) : undefined;
      const changeType = changeTypeFromEnds(previousEndsAt, newEndsAt);

      return {
        id: log.id,
        createdAt: log.createdAt,
        shiftId: log.entityId ?? null,
        cashierUserId,
        cashierUserName: cashier
          ? formatUserDisplayName(cashier.name, cashier.id, cashier.staff?.code)
          : cashierUserId,
        locationId: shift?.locationId ?? shift?.location?.id ?? null,
        locationName: shift?.location?.name ?? null,
        shiftStartedAt: shift?.startedAt ?? null,
        previousEndsAt,
        newEndsAt,
        durationDeltaMinutes: durationDeltaMinutes(previousEndsAt, newEndsAt),
        changeType,
        shiftStatus,
        shiftStatusLabel:
          shiftStatus != null ? (SHIFT_STATUS_LABELS[shiftStatus] ?? String(shiftStatus)) : '—',
        editedByUserId: log.userId,
        editedByUserName: formatUserDisplayName(log.user?.name, log.userId, log.user?.staff?.code),
        reason,
        ipAddress: log.ipAddress ?? null,
      } satisfies ShiftEndDateManualEditReportRow;
    })
    .filter((row) => {
      if (cashierUserIdFilter && cashierUserIdFilter !== '__all__') {
        if (row.cashierUserId !== cashierUserIdFilter) return false;
      }
      if (locationIdFilter && locationIdFilter !== '__all__') {
        if (row.locationId !== locationIdFilter) return false;
      }
      if (changeTypeFilter === 'extended' || changeTypeFilter === 'shortened') {
        if (row.changeType !== changeTypeFilter) return false;
      }
      return Boolean(row.previousEndsAt && row.newEndsAt);
    });

  return {
    success: true,
    data,
    totalRecords: data.length,
    message: hasMore
      ? `More than ${MAX_RECORDS} records exist for this range. Showing first ${MAX_RECORDS}.`
      : undefined,
  };
}
