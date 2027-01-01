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

vi.mock('@/lib/prisma', () => ({ default: prismaMock }));
vi.mock('@/lib/helpers/roster/leave-roster-soft-warn.helper', () => ({
  findApprovedLeaveForDuty: vi.fn().mockResolvedValue([])
}));
vi.mock('@/lib/helpers/roster/weekly-off-soft-warn.helper', () => ({
  findCoveringStandingAssignments: vi.fn().mockResolvedValue([])
}));
vi.mock('@/services/roster-services/holiday-duty-rule', () => ({
  getCalendarHolidayOnDate: vi.fn().mockResolvedValue(null)
}));

import { processStaffShiftForOvertime } from '@/services/overtime-services/overtime-process-staff-shift.service';

describe('processStaffShiftForOvertime', () => {
  beforeEach(() => {
    resetAll();
  });

  it('returns roster OT figures and the review kind for each published duty', async () => {
    fn('staff.findUnique').mockResolvedValue({ id: 's1' });
    fn('rosterAllocation.findMany').mockResolvedValue([
      {
        id: 'alloc-night',
        shiftTypeId: 'st-night',
        hours: 8,
        otHours: 0,
        nightOt: 2,
        roster: 'ENT',
        department: 'Ward',
        unit: 'A',
        isLeave: false,
        allocationSource: 'adhoc',
        holidayId: null,
        holiday: null,
        status: 'published',
        shiftType: {
          id: 'st-night',
          code: 'N',
          name: 'Night',
          startTime: '19:00',
          endTime: '07:00',
          isNightShift: true,
          isOvernight: false
        }
      }
    ]);

    const result = await processStaffShiftForOvertime({
      staffId: 's1',
      shiftDate: '2026-12-02'
    });

    expect(result.success).toBe(true);
    expect(result.data?.duties).toEqual([
      expect.objectContaining({
        rosterAllocationId: 'alloc-night',
        otHours: 0,
        nightOt: 2,
        isNightShift: true,
        isOvernight: false,
        reviewKind: 'night_ot'
      })
    ]);
    expect(fn('rosterAllocation.findMany')).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          staffId: 's1',
          status: { in: ['published', 'amended'] }
        })
      })
    );
  });
});
