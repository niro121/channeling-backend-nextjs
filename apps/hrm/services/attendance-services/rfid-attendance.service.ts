import { format } from 'date-fns';
import { TZDate } from '@date-fns/tz';
import prisma from '@/lib/prisma';
import {
  ATTENDANCE_TIMEZONE,
  colomboDateIsoToUtc,
  toColomboDateIso
} from '@/lib/helpers/attendance/attendance-timezone.helper';
import type {
  RfidAttendanceDashboard,
  RfidAttendanceFilters,
  RfidExceptionKind,
  RfidExceptionRow,
  RfidExceptionsQueue,
  RfidLiveCheckInRow,
  RfidLiveStatusLabel,
  RfidPunchExportRow
} from '@/types/attendance';
import { getDepartmentOptions } from '@/services/organization-services/department.service';
import { getRoomOptions } from '@/services/organization-services/room.service';
import {
  mergeMasterWithLegacy,
  nameByIdFromOptions,
  orgFieldFilterOr,
  partitionLegacyFilterValues,
  type AttendanceFilterOption
} from '@/lib/helpers/attendance/attendance-filter-options.helper';

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[parts.length - 1]![0] ?? ''}`.toUpperCase();
}

function formatTimeLabel(iso: string | null): string {
  if (!iso) return '—';
  const zoned = new TZDate(new Date(iso).getTime(), ATTENDANCE_TIMEZONE);
  return format(zoned, 'HH:mm');
}

function formatDateLabel(dateIso: string): string {
  const d = colomboDateIsoToUtc(dateIso);
  const zoned = new TZDate(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12, 0, 0),
    ATTENDANCE_TIMEZONE
  );
  return format(zoned, 'd MMM yyyy');
}

export function toLiveStatusLabel(input: {
  status: string;
  flags: string[];
}): RfidLiveStatusLabel {
  if (input.status === 'on_leave') return 'Leave';
  if (input.status === 'late') return 'Late';
  if (input.status === 'late_major') return 'Late (Major)';
  if (input.status === 'absent') return 'Absent';
  if (input.status === 'missing_punch') {
    if (input.flags.includes('missing_in')) return 'Missing In';
    return 'Missing Out';
  }
  if (input.status === 'present') return 'In';
  if (input.flags.includes('exception') || input.status === 'not_rostered') {
    return 'Exception';
  }
  return 'In';
}

function pct(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round((part / total) * 1000) / 10;
}

/**
 * RFID Attendance dashboard: summary cards + live check-in rows for a Colombo date.
 */
export async function getRfidAttendanceDashboard(
  filters: RfidAttendanceFilters = {}
): Promise<{
  success: boolean;
  data?: RfidAttendanceDashboard;
  error?: { message?: string };
}> {
  try {
    const dateIso =
      filters.date?.trim().slice(0, 10) || toColomboDateIso(new Date());
    const civilDay = colomboDateIsoToUtc(dateIso);

    const [departmentMaster, roomMaster] = await Promise.all([
      getDepartmentOptions(),
      getRoomOptions()
    ]);

    const dayWhere: Record<string, unknown> = { date: civilDay };
    const andFilters: Record<string, unknown>[] = [];
    if (filters.department?.trim()) {
      const deptFilter = orgFieldFilterOr(
        'department',
        filters.department,
        nameByIdFromOptions(departmentMaster.data ?? [])
      );
      if (deptFilter) andFilters.push(deptFilter);
    }
    if (filters.location?.trim()) {
      const locFilter = orgFieldFilterOr(
        'location',
        filters.location,
        nameByIdFromOptions(roomMaster.data ?? [])
      );
      if (locFilter) andFilters.push(locFilter);
    }
    if (filters.shiftTypeId?.trim() && filters.shiftTypeId !== '__all__') {
      dayWhere.shiftTypeId = filters.shiftTypeId.trim();
    }
    if (filters.staffId?.trim()) {
      dayWhere.staffId = filters.staffId.trim();
    }
    if (andFilters.length) {
      dayWhere.AND = andFilters;
    }

    const [
      days,
      optionDays,
      activeReaders,
      recentDevicePunch,
      exceptionPunchCount,
      shiftTypes
    ] = await Promise.all([
      prisma.attendanceDay.findMany({
        where: dayWhere,
        orderBy: [{ firstInAt: 'desc' }, { staffName: 'asc' }],
        take: 200
      }),
      prisma.attendanceDay.findMany({
        where: { date: civilDay },
        select: {
          staffId: true,
          staffCode: true,
          staffName: true,
          department: true,
          location: true
        },
        take: 500
      }),
      prisma.attendanceDevice.count({ where: { status: 'active' } }),
      prisma.attendancePunch.findFirst({
        where: {
          punchedAt: {
            gte: new Date(Date.now() - 5 * 60 * 1000)
          }
        },
        select: { id: true }
      }),
      prisma.attendancePunch.count({
        where: {
          matchStatus: { in: ['unmatched', 'inactive_staff'] },
          punchedAt: {
            gte: civilDay,
            lt: new Date(civilDay.getTime() + 24 * 60 * 60 * 1000)
          }
        }
      }),
      prisma.shiftType.findMany({
        where: { status: 'active' },
        select: {
          id: true,
          name: true,
          chipLabel: true,
          startTime: true,
          endTime: true
        },
        orderBy: { name: 'asc' },
        take: 100
      })
    ]);

    const present = days.filter((d) => d.status === 'present').length;
    const late = days.filter(
      (d) => d.status === 'late' || d.status === 'late_major'
    ).length;
    const missingPunches = days.filter((d) => d.status === 'missing_punch').length;
    const absent = days.filter((d) => d.status === 'absent').length;
    const rosteredTotal = days.filter((d) => d.status !== 'not_rostered').length;
    const exceptions =
      days.filter(
        (d) =>
          d.flags.includes('exception') || d.status === 'not_rostered'
      ).length + exceptionPunchCount;

    let lateAfterLabel: string | null = null;
    const lateDay = days.find((d) => d.status === 'late' && d.shiftTypeId);
    if (lateDay?.shiftTypeId) {
      const shift = await prisma.shiftType.findUnique({
        where: { id: lateDay.shiftTypeId },
        select: { startTime: true, graceMinutes: true }
      });
      if (shift?.startTime) {
        const [h, m] = shift.startTime.split(':').map(Number);
        const total = (h || 0) * 60 + (m || 0) + (shift.graceMinutes || 0);
        const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
        const mm = String(total % 60).padStart(2, '0');
        lateAfterLabel = `After ${hh}:${mm}`;
      }
    }

    const liveRows: RfidLiveCheckInRow[] = days.map((d) => {
      const statusLabel = toLiveStatusLabel({
        status: d.status,
        flags: d.flags
      });
      const punchedAt = d.firstInAt?.toISOString() ?? d.lastOutAt?.toISOString() ?? null;
      return {
        id: d.id,
        staffId: d.staffId,
        staffCode: d.staffCode,
        staffName: d.staffName,
        department: d.department || '—',
        timeLabel: formatTimeLabel(punchedAt),
        punchedAt,
        statusLabel,
        avatarInitials: initials(d.staffName)
      };
    });

    const staff = [
      ...new Map(
        optionDays.map((d) => [
          d.staffId,
          {
            id: d.staffId,
            name: d.staffCode
              ? `${d.staffName} (${d.staffCode})`
              : d.staffName
          }
        ])
      ).values()
    ].sort((a, b) => a.name.localeCompare(b.name));

    const departmentLegacy = partitionLegacyFilterValues(
      optionDays.map((d) => d.department)
    );
    const locationLegacy = partitionLegacyFilterValues(
      optionDays.map((d) => d.location)
    );
    const [inactiveDepartments, inactiveRooms] = await Promise.all([
      departmentLegacy.objectIds.length
        ? prisma.department.findMany({
            where: { id: { in: departmentLegacy.objectIds } },
            select: { id: true, name: true }
          })
        : Promise.resolve([]),
      locationLegacy.objectIds.length
        ? prisma.room.findMany({
            where: { id: { in: locationLegacy.objectIds } },
            select: { id: true, number: true, code: true }
          })
        : Promise.resolve([])
    ]);
    const unresolvedLocationIds = locationLegacy.objectIds.filter(
      (id) => !inactiveRooms.some((row) => row.id === id)
    );
    const locationAsDepartments = unresolvedLocationIds.length
      ? await prisma.department.findMany({
          where: { id: { in: unresolvedLocationIds } },
          select: { id: true, name: true }
        })
      : [];

    const departmentOptions = mergeMasterWithLegacy(
      [
        ...(departmentMaster.data ?? []),
        ...inactiveDepartments.map((row) => ({ id: row.id, name: row.name }))
      ],
      [...departmentLegacy.objectIds, ...departmentLegacy.labels]
    );
    const locationOptions = mergeMasterWithLegacy(
      [
        ...(roomMaster.data ?? []),
        ...inactiveRooms.map((row) => ({
          id: row.id,
          name: row.code ? `${row.number} (${row.code})` : row.number
        })),
        ...locationAsDepartments.map((row) => ({ id: row.id, name: row.name }))
      ] as AttendanceFilterOption[],
      [...locationLegacy.objectIds, ...locationLegacy.labels]
    );

    return {
      success: true,
      data: {
        date: dateIso,
        dateLabel: formatDateLabel(dateIso),
        activeReaderCount: activeReaders,
        streaming: Boolean(recentDevicePunch),
        summary: {
          present: present + late,
          presentPct: pct(present + late, rosteredTotal || days.length),
          late,
          lateAfterLabel,
          missingPunches,
          absent,
          absentPct: pct(absent, rosteredTotal || days.length),
          exceptions,
          rosteredTotal
        },
        liveRows,
        filterOptions: {
          departments: departmentOptions,
          locations: locationOptions,
          shifts: shiftTypes.map((s) => {
            const label = s.chipLabel?.trim() || s.name;
            return {
              id: s.id,
              name: `${label} (${s.startTime}–${s.endTime})`
            };
          }),
          staff
        }
      }
    };
  } catch (error: any) {
    console.error('getRfidAttendanceDashboard error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load RFID attendance' }
    };
  }
}

/**
 * Export immutable punches for the RFID live page date (optional staff / day filters).
 */
export async function getRfidAttendancePunchesForExport(
  filters: RfidAttendanceFilters = {}
): Promise<{
  success: boolean;
  data?: RfidPunchExportRow[];
  error?: { message?: string };
}> {
  try {
    const dateIso =
      filters.date?.trim().slice(0, 10) || toColomboDateIso(new Date());
    const civilDay = colomboDateIsoToUtc(dateIso);
    const dayEnd = new Date(civilDay.getTime() + 24 * 60 * 60 * 1000);

    let staffIds: string[] | null = null;
    const needsDayFilter =
      Boolean(filters.department?.trim()) ||
      Boolean(filters.location?.trim()) ||
      Boolean(filters.shiftTypeId?.trim() && filters.shiftTypeId !== '__all__');

    if (needsDayFilter) {
      const dayWhere: Record<string, unknown> = { date: civilDay };
      if (filters.department?.trim()) {
        dayWhere.department = filters.department.trim();
      }
      if (filters.location?.trim()) {
        dayWhere.location = filters.location.trim();
      }
      if (filters.shiftTypeId?.trim() && filters.shiftTypeId !== '__all__') {
        dayWhere.shiftTypeId = filters.shiftTypeId.trim();
      }
      if (filters.staffId?.trim()) {
        dayWhere.staffId = filters.staffId.trim();
      }
      const days = await prisma.attendanceDay.findMany({
        where: dayWhere,
        select: { staffId: true }
      });
      staffIds = [...new Set(days.map((d) => d.staffId))];
      if (staffIds.length === 0) {
        return { success: true, data: [] };
      }
    }

    const punchWhere: Record<string, unknown> = {
      punchedAt: { gte: civilDay, lt: dayEnd }
    };
    if (staffIds) {
      punchWhere.staffId = { in: staffIds };
    } else if (filters.staffId?.trim()) {
      punchWhere.staffId = filters.staffId.trim();
    }

    const punches = await prisma.attendancePunch.findMany({
      where: punchWhere,
      orderBy: { punchedAt: 'desc' },
      take: 5000
    });

    const punchStaffIds = [
      ...new Set(
        punches.map((p) => p.staffId).filter((id): id is string => Boolean(id))
      )
    ];
    const [dayStaff, staffRows] = await Promise.all([
      punchStaffIds.length
        ? prisma.attendanceDay.findMany({
            where: { date: civilDay, staffId: { in: punchStaffIds } },
            select: {
              staffId: true,
              staffCode: true,
              staffName: true,
              department: true
            }
          })
        : Promise.resolve([]),
      punchStaffIds.length
        ? prisma.staff.findMany({
            where: { id: { in: punchStaffIds } },
            select: {
              id: true,
              code: true,
              name: true,
              employmentDetails: true
            }
          })
        : Promise.resolve([])
    ]);
    const dayByStaff = new Map(dayStaff.map((d) => [d.staffId, d]));
    const staffById = new Map(staffRows.map((s) => [s.id, s]));

    const data: RfidPunchExportRow[] = punches.map((p) => {
      const day = p.staffId ? dayByStaff.get(p.staffId) : undefined;
      const staff = p.staffId ? staffById.get(p.staffId) : undefined;
      const emp = (
        staff?.employmentDetails as {
          employment?: { department?: string | null };
        } | null
      )?.employment;
      const staffName =
        day?.staffName?.trim() ||
        staff?.name?.trim() ||
        (p.matchStatus === 'unmatched' ? 'Unmatched' : '—');
      const staffCode = day?.staffCode?.trim() || staff?.code?.trim() || '—';
      const department =
        day?.department?.trim() || emp?.department?.trim() || '—';

      const zoned = new TZDate(p.punchedAt.getTime(), ATTENDANCE_TIMEZONE);
      return {
        punchedAt: p.punchedAt.toISOString(),
        punchedAtLabel: format(zoned, 'd MMM yyyy HH:mm:ss'),
        deviceCode: p.deviceCode || '—',
        externalPunchId: p.externalPunchId,
        rfid: p.rfid,
        staffCode,
        staffName,
        department,
        direction: p.direction || 'unknown',
        source: p.source || 'device',
        matchStatus: p.matchStatus
      };
    });

    return { success: true, data };
  } catch (error: any) {
    console.error('getRfidAttendancePunchesForExport error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to export punches' }
    };
  }
}

const EXCEPTION_KIND_LABELS: Record<RfidExceptionKind, string> = {
  unmatched_rfid: 'Unmatched RFID',
  inactive_staff: 'Inactive staff',
  day_exception: 'Day exception',
  not_rostered: 'Not rostered'
};

/**
 * Ops queue for RFID Exceptions card: unmatched / inactive punches + flagged days.
 */
export async function getRfidAttendanceExceptions(
  filters: RfidAttendanceFilters = {}
): Promise<{
  success: boolean;
  data?: RfidExceptionsQueue;
  error?: { message?: string };
}> {
  try {
    const dateIso =
      filters.date?.trim().slice(0, 10) || toColomboDateIso(new Date());
    const civilDay = colomboDateIsoToUtc(dateIso);
    const dayEnd = new Date(civilDay.getTime() + 24 * 60 * 60 * 1000);

    const dayWhere: Record<string, unknown> = { date: civilDay };
    if (filters.department?.trim()) {
      dayWhere.department = filters.department.trim();
    }
    if (filters.location?.trim()) {
      dayWhere.location = filters.location.trim();
    }
    if (filters.shiftTypeId?.trim() && filters.shiftTypeId !== '__all__') {
      dayWhere.shiftTypeId = filters.shiftTypeId.trim();
    }
    if (filters.staffId?.trim()) {
      dayWhere.staffId = filters.staffId.trim();
    }

    const punchWhere: Record<string, unknown> = {
      matchStatus: { in: ['unmatched', 'inactive_staff'] },
      punchedAt: { gte: civilDay, lt: dayEnd }
    };
    if (filters.staffId?.trim()) {
      punchWhere.staffId = filters.staffId.trim();
    }

    const [punches, flaggedDays] = await Promise.all([
      prisma.attendancePunch.findMany({
        where: punchWhere,
        orderBy: { punchedAt: 'desc' },
        take: 300
      }),
      prisma.attendanceDay.findMany({
        where: {
          ...dayWhere,
          OR: [
            { status: 'not_rostered' },
            { flags: { has: 'exception' } }
          ]
        },
        orderBy: [{ firstInAt: 'desc' }, { staffName: 'asc' }],
        take: 300
      })
    ]);

    const rows: RfidExceptionRow[] = [];

    for (const p of punches) {
      const kind: RfidExceptionKind =
        p.matchStatus === 'inactive_staff'
          ? 'inactive_staff'
          : 'unmatched_rfid';
      const punchedAtIso = p.punchedAt.toISOString();
      rows.push({
        id: `punch:${p.id}`,
        kind,
        kindLabel: EXCEPTION_KIND_LABELS[kind],
        timeLabel: formatTimeLabel(punchedAtIso),
        punchedAt: punchedAtIso,
        rfid: p.rfid,
        deviceCode: p.deviceCode || null,
        staffId: p.staffId,
        staffCode: null,
        staffName:
          kind === 'unmatched_rfid' ? 'Unmatched' : 'Inactive staff',
        department: null,
        detail:
          kind === 'unmatched_rfid'
            ? `No active staff enrolled with RFID ${p.rfid}. Enroll on Staff → General, then punches rematch on next ingest.`
            : `RFID ${p.rfid} matched an inactive staff record.`,
        dayId: null,
        punchId: p.id
      });
    }

    for (const d of flaggedDays) {
      const kind: RfidExceptionKind =
        d.status === 'not_rostered' ? 'not_rostered' : 'day_exception';
      const punchedAt =
        d.firstInAt?.toISOString() ?? d.lastOutAt?.toISOString() ?? null;
      rows.push({
        id: `day:${d.id}`,
        kind,
        kindLabel: EXCEPTION_KIND_LABELS[kind],
        timeLabel: formatTimeLabel(punchedAt),
        punchedAt,
        rfid: null,
        deviceCode: null,
        staffId: d.staffId,
        staffCode: d.staffCode || null,
        staffName: d.staffName || null,
        department: d.department || null,
        detail:
          kind === 'not_rostered'
            ? 'Punch / day exists without a planned duty for this date.'
            : `Flagged day (${d.flags.join(', ') || 'exception'}). Review on Daily Attendance or Corrections.`,
        dayId: d.id,
        punchId: null
      });
    }

    rows.sort((a, b) => {
      const at = a.punchedAt ? new Date(a.punchedAt).getTime() : 0;
      const bt = b.punchedAt ? new Date(b.punchedAt).getTime() : 0;
      return bt - at;
    });

    const counts: Record<RfidExceptionKind, number> = {
      unmatched_rfid: 0,
      inactive_staff: 0,
      day_exception: 0,
      not_rostered: 0
    };
    for (const row of rows) {
      counts[row.kind] += 1;
    }

    return {
      success: true,
      data: {
        date: dateIso,
        dateLabel: formatDateLabel(dateIso),
        total: rows.length,
        counts,
        rows
      }
    };
  } catch (error: any) {
    console.error('getRfidAttendanceExceptions error:', error);
    return {
      success: false,
      error: { message: error.message || 'Failed to load exceptions' }
    };
  }
}
