import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  findUnique,
  update,
  create,
  assignmentFindMany,
  allocationFindMany,
  amendmentFindMany
} = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  create: vi.fn(),
  assignmentFindMany: vi.fn(),
  allocationFindMany: vi.fn(),
  amendmentFindMany: vi.fn()
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    shiftType: { findUnique, update, create },
    staffShiftAssignment: { findMany: assignmentFindMany },
    rosterAllocation: { findMany: allocationFindMany },
    rosterAmendment: { findMany: amendmentFindMany }
  },
  Prisma: {}
}));

// Auth modules need production secrets at import time; the service never uses them here.
vi.mock('@/lib/session', () => ({ getSession: vi.fn(), getCurrentUser: vi.fn() }));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));

import { createShiftType, updateShiftType } from '@/services/roster-services/shift-type.service';

const existing = {
  id: 'st1',
  name: 'Day',
  startTime: '07:00',
  endTime: '19:00',
  breakMinutes: 0,
  isOvernight: false,
  holidayMode: 'observes',
  holidayEligible: false
};

describe('shift-type.service module', () => {
  beforeEach(() => {
    findUnique.mockReset();
    update.mockReset();
    create.mockReset();
    assignmentFindMany.mockReset().mockResolvedValue([]);
    allocationFindMany.mockReset().mockResolvedValue([]);
    amendmentFindMany.mockReset().mockResolvedValue([]);
  });

  it('loads without throwing (schemas build at import time)', () => {
    expect(typeof createShiftType).toBe('function');
    expect(typeof updateShiftType).toBe('function');
  });

  it('create rejects a shift that crosses 07:00', async () => {
    const result = await createShiftType({
      name: 'Bad',
      startTime: '05:00',
      endTime: '13:00'
    } as never);
    expect(result.success).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it('update rejects changing only endTime so the duty crosses 07:00', async () => {
    // Existing 19:00 -> 07:00 is valid; editing only endTime to 08:00 would cross 07:00.
    findUnique.mockResolvedValue({ ...existing, startTime: '19:00', endTime: '07:00' });
    const bad = await updateShiftType('st1', { endTime: '08:00' });
    expect(bad.success).toBe(false);
    expect(bad.error?.issues?.endTime?.length).toBeGreaterThan(0);
    expect(update).not.toHaveBeenCalled();
  });

  describe('time lock while the shift type is in use', () => {
    it('blocks a time change when duties use the shift type', async () => {
      findUnique.mockResolvedValue(existing);
      allocationFindMany.mockResolvedValue([{ shiftTypeId: 'st1' }]);

      const result = await updateShiftType('st1', { endTime: '15:00' });

      expect(result.success).toBe(false);
      expect(result.error?.issues?.endTime?.length).toBeGreaterThan(0);
      expect(result.error?.issues?.startTime).toBeUndefined();
      expect(update).not.toHaveBeenCalled();
    });

    it('blocks a time change when only an amendment uses the shift type', async () => {
      findUnique.mockResolvedValue(existing);
      amendmentFindMany
        .mockResolvedValueOnce([{ originalShiftTypeId: 'st1' }])
        .mockResolvedValueOnce([]);

      const result = await updateShiftType('st1', { startTime: '08:00' });

      expect(result.success).toBe(false);
      expect(result.error?.issues?.startTime?.length).toBeGreaterThan(0);
      expect(update).not.toHaveBeenCalled();
    });

    it('allows other edits when the times are unchanged', async () => {
      findUnique.mockResolvedValue(existing);
      allocationFindMany.mockResolvedValue([{ shiftTypeId: 'st1' }]);
      update.mockResolvedValue({ ...existing, name: 'Day shift' });

      const result = await updateShiftType('st1', {
        name: 'Day shift',
        startTime: '07:00',
        endTime: '19:00'
      });

      expect(result.success).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
      // Unchanged times never trigger the usage lookup.
      expect(allocationFindMany).not.toHaveBeenCalled();
    });

    it('allows a time change when nothing uses the shift type', async () => {
      findUnique.mockResolvedValue(existing);
      update.mockResolvedValue({ ...existing, endTime: '15:00' });

      const result = await updateShiftType('st1', { endTime: '15:00' });

      expect(result.success).toBe(true);
      expect(update).toHaveBeenCalledTimes(1);
    });
  });

  it('update rejects changing only startTime so the duty crosses 07:00', async () => {
    findUnique.mockResolvedValue(existing);
    const result = await updateShiftType('st1', { startTime: '05:00' });
    expect(result.success).toBe(false);
    expect(result.error?.issues?.endTime?.length).toBeGreaterThan(0);
    expect(update).not.toHaveBeenCalled();
  });
});
