import { beforeEach, describe, expect, it, vi } from 'vitest';

const { fn, prismaMock, resetAll } = vi.hoisted(() => {
  const fns = new Map<string, ReturnType<typeof vi.fn>>();
  const get = (path: string) => {
    let existing = fns.get(path);
    if (!existing) {
      existing = vi.fn().mockResolvedValue([]);
      fns.set(path, existing);
    }
    return existing;
  };
  const prismaMock = new Proxy(
    {},
    {
      get: (_target, model) =>
        typeof model === 'string'
          ? new Proxy(
              {},
              {
                get: (_inner, method) =>
                  typeof method === 'string' ? get(`${model}.${method}`) : undefined
              }
            )
          : undefined
    }
  );
  const resetAll = () => {
    for (const mock of fns.values()) mock.mockReset().mockResolvedValue([]);
  };
  return { fn: get, prismaMock, resetAll };
});

vi.mock('@/lib/prisma', () => ({ default: prismaMock, Prisma: {} }));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/services/roster-services/shift-roster.service', () => ({
  saveRosterAllocationDraft: vi.fn()
}));
vi.mock('@/lib/helpers/resolve-auth-users.helper', () => ({
  resolveAuthUsers: vi.fn(async (rows: unknown[]) => rows)
}));
vi.mock('@/lib/helpers/roster/leave-roster-soft-warn.helper', () => ({
  assertLeaveSoftWarn: vi.fn().mockResolvedValue({ ok: true, hits: [] }),
  loadApprovedLeaveHitsByStaffInRange: vi.fn().mockResolvedValue(new Map()),
  approvedLeaveHitsCoverDuty: vi.fn().mockReturnValue(false)
}));
vi.mock('@/lib/helpers/roster/weekly-off-soft-warn.helper', () => ({
  assertWeeklyOffSoftWarn: vi.fn().mockResolvedValue({ ok: true, hits: [] })
}));
vi.mock('@/lib/helpers/roster/shifts-per-person-per-day.helper', () => ({
  getShiftsPerPersonPerDayLimit: vi.fn().mockResolvedValue({
    limit: 1,
    rosterCode: 'ENT'
  }),
  assertStaffDayShiftLimit: vi.fn().mockResolvedValue({
    ok: true,
    limit: 1,
    existingCount: 0,
    rosterCode: 'ENT'
  })
}));

import { saveRosterAllocationDraft } from '@/services/roster-services/shift-roster.service';
import {
  approvedLeaveHitsCoverDuty,
  loadApprovedLeaveHitsByStaffInRange
} from '@/lib/helpers/roster/leave-roster-soft-warn.helper';
import {
  deleteDutyAllocation,
  getDutyConflictPreview,
  getDutyRoster,
  saveDutyAllocation,
  updateDutyAttendance
} from '@/services/roster-services/duty-roster.service';

const draftCell = {
  id: 'alloc1',
  status: 'draft',
  date: new Date('2026-12-02T00:00:00.000Z'),
  department: 'ENT Department',
  unit: '',
  roster: 'ENT',
  shiftRosterId: 'period-draft'
};

const publishedCell = {
  ...draftCell,
  status: 'published',
  shiftRosterId: 'period-pub'
};

describe('duty-roster published write lock', () => {
  beforeEach(() => {
    resetAll();
    vi.mocked(saveRosterAllocationDraft).mockReset();
  });

  it('blocks updating a published cell', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue(publishedCell);

    const result = await saveDutyAllocation({
      allocationId: 'alloc1',
      staffId: 's1',
      shiftTypeId: 'st1',
      rosterDate: new Date('2026-12-02'),
      periodFromDate: new Date('2026-11-30'),
      periodToDate: new Date('2026-12-06'),
      dutyLocationDepartmentId: 'dept1',
      allocationSource: 'adhoc'
    } as never);

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/published/i);
    expect(saveRosterAllocationDraft).not.toHaveBeenCalled();
  });

  it('blocks updating a draft cell that belongs to a published period', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue(draftCell);
    fn('shiftRoster.findFirst').mockResolvedValue({ id: 'period-draft' });

    const result = await saveDutyAllocation({
      allocationId: 'alloc1',
      staffId: 's1',
      shiftTypeId: 'st1',
      rosterDate: new Date('2026-12-02'),
      periodFromDate: new Date('2026-11-30'),
      periodToDate: new Date('2026-12-06'),
      dutyLocationDepartmentId: 'dept1',
      allocationSource: 'adhoc'
    } as never);

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/published/i);
    expect(fn('shiftRoster.findFirst')).toHaveBeenCalled();
    expect(saveRosterAllocationDraft).not.toHaveBeenCalled();
  });

  it('allows updating a draft cell when no published period matches', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue(draftCell);
    fn('shiftRoster.findFirst').mockResolvedValue(null);
    fn('staff.findUnique').mockResolvedValue(null);
    vi.mocked(saveRosterAllocationDraft).mockResolvedValue({
      success: true,
      message: 'ok'
    } as never);

    const result = await saveDutyAllocation({
      allocationId: 'alloc1',
      staffId: 's1',
      shiftTypeId: 'st1',
      rosterDate: new Date('2026-12-02'),
      periodFromDate: new Date('2026-11-30'),
      periodToDate: new Date('2026-12-06'),
      dutyLocationDepartmentId: 'dept1',
      allocationSource: 'adhoc'
    } as never);

    expect(result.success).toBe(true);
    expect(saveRosterAllocationDraft).toHaveBeenCalledTimes(1);
  });

  it('blocks deleting a published cell and keeps the amendment hint', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue(publishedCell);

    const result = await deleteDutyAllocation('alloc1');

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/amendment/i);
    expect(fn('rosterAllocation.delete')).not.toHaveBeenCalled();
  });

  it('blocks attendance updates on an amended cell', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue({
      ...publishedCell,
      status: 'amended'
    });

    const result = await updateDutyAttendance({
      allocationId: 'alloc1',
      attendance: 'present'
    });

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/published/i);
    expect(fn('rosterAllocation.update')).not.toHaveBeenCalled();
  });

  it('deletes a writable draft cell', async () => {
    fn('rosterAllocation.findUnique').mockResolvedValue(draftCell);
    fn('shiftRoster.findFirst').mockResolvedValue(null);
    fn('rosterAllocation.delete').mockResolvedValue({ id: 'alloc1' });

    const result = await deleteDutyAllocation('alloc1');

    expect(result.success).toBe(true);
    expect(fn('rosterAllocation.delete')).toHaveBeenCalledTimes(1);
  });
});

describe('duty-roster conflict preview', () => {
  beforeEach(() => {
    resetAll();
  });

  it('blocks when the same shift type already exists that day', async () => {
    fn('staff.findUnique').mockResolvedValue({
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT', department: 'ENT' } },
      shiftAssignments: []
    });
    fn('shiftType.findUnique').mockResolvedValue({
      startTime: '07:00',
      name: 'Morning',
      chipLabel: 'M',
      code: 'SHF-1'
    });
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        id: 'other',
        shiftTypeId: 'st1',
        status: 'draft',
        shiftType: {
          name: 'Morning',
          chipLabel: 'M',
          code: 'SHF-1',
          startTime: '07:00',
          endTime: '13:00'
        }
      }
    ]);

    const result = await getDutyConflictPreview({
      staffId: 's1',
      dutyDate: new Date('2026-12-02'),
      shiftTypeId: 'st1'
    });

    expect(result.success).toBe(true);
    expect(result.data?.blocksSave).toBe(true);
    expect(result.data?.sameShiftTypeExists).toBe(true);
    expect(result.data?.blockReason).toMatch(/already has this shift type/i);
  });

  it('returns an empty preview when staff or date is missing', async () => {
    const result = await getDutyConflictPreview({
      staffId: '',
      dutyDate: new Date('2026-12-02')
    });

    expect(result.success).toBe(true);
    expect(result.data?.blocksSave).toBe(false);
    expect(result.data?.allocations).toEqual([]);
  });
});

describe('duty-roster leave and holiday browse', () => {
  beforeEach(() => {
    resetAll();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockReset();
    vi.mocked(approvedLeaveHitsCoverDuty).mockReset();
    vi.mocked(loadApprovedLeaveHitsByStaffInRange).mockResolvedValue(new Map());
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(false);
  });

  it('attaches holidayByDay and approved-leave hints to list rows', async () => {
    const dutyDate = new Date('2026-12-25T00:00:00.000Z');
    const allocation = {
      id: 'alloc1',
      staffId: 's1',
      shiftTypeId: 'st1',
      date: dutyDate,
      staffCode: 'ST-1',
      staffName: 'Nimal',
      department: 'ENT Department',
      unit: '',
      roster: 'ENT',
      shiftRosterId: 'period-draft',
      status: 'draft',
      isLeave: false,
      dutyLocation: 'ENT',
      dutyLocationDepartmentId: 'dept1',
      dutyZoneId: null,
      dutyRoomId: null,
      allocationSource: 'adhoc',
      staffShiftAssignmentId: null,
      supervisorId: null,
      supervisorName: '',
      attendance: null,
      comments: '',
      createdAt: dutyDate,
      updatedAt: dutyDate,
      createdBy: null,
      updatedBy: null,
      shiftType: {
        name: 'Morning',
        code: 'SHF-1',
        chipLabel: 'M',
        startTime: '07:00',
        endTime: '13:00'
      }
    };
    fn('rosterAllocation.count').mockResolvedValue(1);
    fn('rosterAllocation.findMany').mockResolvedValue([allocation]);
    fn('staffShiftAssignment.findMany').mockResolvedValue([{ staffId: 's1' }]);
    fn('rosterAllocation.groupBy').mockResolvedValue([]);
    fn('shiftRoster.findMany').mockResolvedValue([]);
    fn('holidayCalendar.findMany').mockResolvedValue([
      { date: dutyDate, name: 'Christmas Day' }
    ]);
    vi.mocked(approvedLeaveHitsCoverDuty).mockReturnValue(true);

    const result = await getDutyRoster({
      dutyDate: '2026-12-25',
      view: 'list'
    });

    expect(result.success).toBe(true);
    expect(result.data?.holidayByDay?.['2026-12-25']).toBe('Christmas Day');
    expect(result.data?.records?.[0]?.holidayName).toBe('Christmas Day');
    expect(result.data?.records?.[0]?.hasApprovedLeave).toBe(true);
    expect(loadApprovedLeaveHitsByStaffInRange).toHaveBeenCalled();
  });
});
