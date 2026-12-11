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
vi.mock('@archmage/db-auth', () => ({
  authPrisma: {
    user: { findMany: vi.fn().mockResolvedValue([]) }
  }
}));
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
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
vi.mock('@/services/organization-services/department.service', () => ({
  getDepartmentOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/organization-services/unit.service', () => ({
  getUnitOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/hr-admin-services/designation.service', () => ({
  getDesignationOptions: vi.fn().mockResolvedValue({ data: [] })
}));
vi.mock('@/services/hr-admin-services/staff-grade.service', () => ({
  getStaffGradeOptions: vi.fn().mockResolvedValue({ data: [] })
}));

import {
  getRosterAmendmentConflictPreview,
  rejectRosterAmendments
} from '@/services/roster-services/roster-amendment.service';

describe('roster-amendment reject remarks', () => {
  beforeEach(() => {
    resetAll();
  });

  it('requires remarks when rejecting', async () => {
    const result = await rejectRosterAmendments(['amd1'], undefined, '   ');

    expect(result.success).toBe(false);
    expect(result.error?.message).toMatch(/remarks/i);
    expect(fn('rosterAmendment.findMany')).not.toHaveBeenCalled();
  });

  it('rejects draft rows when remarks are provided', async () => {
    fn('rosterAmendment.findMany').mockResolvedValue([
      {
        id: 'amd1',
        code: 'RA-1',
        status: 'pending_approval',
        remarks: ''
      }
    ]);
    fn('rosterAmendment.updateMany').mockResolvedValue({ count: 1 });

    const result = await rejectRosterAmendments(
      ['amd1'],
      { id: 'u1', name: 'Admin' } as never,
      'Coverage conflict'
    );

    expect(result.success).toBe(true);
    expect(result.data?.count).toBe(1);
    expect(fn('rosterAmendment.updateMany')).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'rejected',
          remarks: 'Coverage conflict'
        })
      })
    );
  });
});

describe('roster-amendment conflict preview', () => {
  beforeEach(() => {
    resetAll();
  });

  it('info mode never blocks and describes remaining duties after cancel', async () => {
    fn('staff.findUnique').mockResolvedValue({
      code: 'ST-1',
      name: 'Nimal',
      employmentDetails: { employment: { roster: 'ENT', department: 'ENT' } },
      shiftAssignments: []
    });
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        id: 'other',
        shiftTypeId: 'st2',
        status: 'published',
        shiftType: {
          name: 'Evening',
          chipLabel: 'E',
          startTime: '13:00',
          endTime: '19:00'
        }
      }
    ]);

    const result = await getRosterAmendmentConflictPreview({
      staffId: 's1',
      dutyDate: '2026-12-02',
      excludeAllocationId: 'cancel-me',
      mode: 'info'
    });

    expect(result.success).toBe(true);
    expect(result.data?.blocksSave).toBe(false);
    expect(result.data?.infoMessage).toMatch(/still rostered/i);
    expect(result.data?.allocations).toHaveLength(1);
  });
});
