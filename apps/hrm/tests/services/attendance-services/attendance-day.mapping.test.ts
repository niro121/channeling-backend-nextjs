import { describe, expect, it } from 'vitest';
import { colomboWallTimeToUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import {
  allocationPostsToCivilDay,
  attendanceCivilDaysForAllocation,
  resolvePunchWindow
} from '@/services/attendance-services/attendance-day.service';

const monday = new Date('2026-03-02T00:00:00.000Z');
const tuesday = new Date('2026-03-03T00:00:00.000Z');

function nightAlloc(overrides?: {
  attendanceAllocation?: string | null;
}) {
  return {
    id: 'alloc-1',
    staffId: 'staff-1',
    date: monday,
    isLeave: false,
    department: '',
    dutyLocation: '',
    attendanceAllocation: overrides?.attendanceAllocation ?? 'shift_start',
    startAt: null,
    endAt: null,
    staffCode: 'S1',
    staffName: 'Nurse',
    shiftType: {
      id: 'st-night',
      startTime: '19:00',
      endTime: '07:00',
      graceMinutes: 0,
      lateThresholdMinutes: 15,
      earlyExitThresholdMinutes: 0,
      isOvernight: true
    }
  };
}

describe('attendanceCivilDaysForAllocation (roster day)', () => {
  it('posts a night duty ending at 07:00 to the start roster day', () => {
    const days = attendanceCivilDaysForAllocation(nightAlloc());
    expect(days).toHaveLength(1);
    expect(days[0]!.toISOString()).toBe(monday.toISOString());
  });

  it('keeps shift_end on the same roster day when the duty ends at 07:00', () => {
    const days = attendanceCivilDaysForAllocation(
      nightAlloc({ attendanceAllocation: 'shift_end' })
    );
    expect(days).toHaveLength(1);
    expect(days[0]!.toISOString()).toBe(monday.toISOString());
  });

  it('does not split a compliant overnight duty across two roster days', () => {
    const days = attendanceCivilDaysForAllocation(
      nightAlloc({ attendanceAllocation: 'split_both' })
    );
    expect(days).toHaveLength(1);
    expect(days[0]!.toISOString()).toBe(monday.toISOString());
  });

  it('posts a day shift to its start roster day', () => {
    const days = attendanceCivilDaysForAllocation({
      date: monday,
      attendanceAllocation: null,
      shiftType: {
        startTime: '07:00',
        endTime: '15:00',
        isOvernight: false
      }
    });
    expect(days[0]!.toISOString()).toBe(monday.toISOString());
  });
});

describe('allocationPostsToCivilDay', () => {
  it('matches the Monday roster day for a Monday night duty', () => {
    expect(allocationPostsToCivilDay(nightAlloc(), monday)).toBe(true);
    expect(allocationPostsToCivilDay(nightAlloc(), tuesday)).toBe(false);
  });
});

describe('resolvePunchWindow', () => {
  it('covers the overnight window including early Tuesday punches before 07:00', () => {
    const { windowStart, windowEnd } = resolvePunchWindow(nightAlloc());
    const mon1900 = colomboWallTimeToUtc(monday, 19, 0);
    const tue0700 = colomboWallTimeToUtc(tuesday, 7, 0);
    const tue0530 = colomboWallTimeToUtc(tuesday, 5, 30);

    expect(windowStart.getTime()).toBeLessThan(mon1900.getTime());
    expect(windowEnd.getTime()).toBeGreaterThan(tue0700.getTime());
    expect(tue0530.getTime()).toBeGreaterThanOrEqual(windowStart.getTime());
    expect(tue0530.getTime()).toBeLessThan(windowEnd.getTime());
  });
});
