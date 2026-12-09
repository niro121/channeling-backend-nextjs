import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findMany, assertStaffDayShiftLimit } = vi.hoisted(() => ({
  findMany: vi.fn(),
  assertStaffDayShiftLimit: vi.fn()
}));

vi.mock('@/lib/prisma', () => ({
  default: { rosterAllocation: { findMany } }
}));

vi.mock('@/lib/helpers/roster/shifts-per-person-per-day.helper', () => ({
  assertStaffDayShiftLimit
}));

import { assertStaffCanTakeDuty } from '@/lib/helpers/roster/roster-duty-time.helper';

const monday = new Date(Date.UTC(2026, 0, 5));
const okLimit = { ok: true, limit: 1, existingCount: 0, rosterCode: 'R1' };

describe('assertStaffCanTakeDuty', () => {
  beforeEach(() => {
    findMany.mockReset();
    assertStaffDayShiftLimit.mockReset();
    findMany.mockResolvedValue([]);
    assertStaffDayShiftLimit.mockResolvedValue(okLimit);
  });

  it('allows a duty with no conflicts', async () => {
    const result = await assertStaffCanTakeDuty({
      staffId: 's1',
      civilDate: monday,
      startTime: '07:00',
      endTime: '15:00'
    });
    expect(result.ok).toBe(true);
  });

  it('blocks when the roster-day limit is already reached', async () => {
    assertStaffDayShiftLimit.mockResolvedValue({
      ok: false,
      limit: 1,
      existingCount: 1,
      rosterCode: 'R1',
      message: 'This staff member already has a shift on 05 Jan 2026.',
      issues: {}
    });
    const result = await assertStaffCanTakeDuty({
      staffId: 's1',
      civilDate: monday,
      startTime: '07:00',
      endTime: '15:00'
    });
    expect(result).toEqual({
      ok: false,
      message: 'This staff member already has a shift on 05 Jan 2026.'
    });
    // The overlap check is skipped once the day limit fails.
    expect(findMany).not.toHaveBeenCalled();
  });

  it('blocks a duty that overlaps another duty for the same staff', async () => {
    findMany.mockResolvedValue([
      {
        date: monday,
        shiftType: { name: 'Day', startTime: '07:00', endTime: '19:00' }
      }
    ]);
    const result = await assertStaffCanTakeDuty({
      staffId: 's1',
      civilDate: monday,
      startTime: '09:00',
      endTime: '17:00'
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/overlaps Day/);
  });

  it('excludes the row being changed from the overlap check', async () => {
    await assertStaffCanTakeDuty({
      staffId: 's1',
      civilDate: monday,
      startTime: '07:00',
      endTime: '15:00',
      excludeAllocationId: 'a1'
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: 'a1' } })
      })
    );
  });

  it('passes the duty start to the day-limit check', async () => {
    await assertStaffCanTakeDuty({
      staffId: 's1',
      civilDate: monday,
      startTime: '19:00',
      endTime: '07:00',
      rosterCode: 'R1'
    });
    expect(assertStaffDayShiftLimit).toHaveBeenCalledWith(
      expect.objectContaining({ startTime: '19:00', rosterCode: 'R1', issueField: 'dutyDate' })
    );
  });
});
