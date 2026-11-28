import { beforeEach, describe, expect, it, vi } from 'vitest';

const { findUnique, update, create } = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
  create: vi.fn()
}));

vi.mock('@/lib/prisma', () => ({
  default: {
    shiftType: { findUnique, update, create }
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

  it('update rejects changing only startTime so the duty crosses 07:00', async () => {
    findUnique.mockResolvedValue(existing);
    const result = await updateShiftType('st1', { startTime: '05:00' });
    expect(result.success).toBe(false);
    expect(result.error?.issues?.endTime?.length).toBeGreaterThan(0);
    expect(update).not.toHaveBeenCalled();
  });
});
