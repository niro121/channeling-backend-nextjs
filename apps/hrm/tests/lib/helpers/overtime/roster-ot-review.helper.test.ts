import { describe, expect, it } from 'vitest';
import {
  dutiesForRosterOtReview,
  rosterOtReviewHours,
  rosterOtReviewKindForDuty
} from '@/lib/helpers/overtime/roster-ot-review.helper';
import type { OvertimeProcessShiftDuty } from '@/types/overtime';

function duty(
  overrides: Partial<OvertimeProcessShiftDuty>
): OvertimeProcessShiftDuty {
  const base: OvertimeProcessShiftDuty = {
    rosterAllocationId: 'alloc-1',
    shiftTypeId: 'st-1',
    shiftLabel: 'Day',
    shiftStart: '07:00',
    shiftEnd: '15:00',
    hours: 8,
    otHours: 0,
    nightOt: 0,
    isNightShift: false,
    isOvernight: false,
    roster: 'ENT',
    department: 'ENT',
    unit: 'Ward',
    isLeave: false,
    allocationSource: 'adhoc',
    holidayId: null,
    holidayName: null,
    status: 'published',
    reviewKind: null
  };
  const merged = { ...base, ...overrides };
  return {
    ...merged,
    reviewKind: rosterOtReviewKindForDuty(merged)
  };
}

describe('rosterOtReviewKindForDuty', () => {
  it('assigns an extra duty even when the shift is a night shift', () => {
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'extra',
        otHours: 8,
        nightOt: 2,
        isNightShift: true,
        isOvernight: false
      })
    ).toBe('extra_duty');
  });

  it('assigns night OT only when night hours are allocated and the duty is not extra', () => {
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'adhoc',
        otHours: 0,
        nightOt: 2,
        isNightShift: true,
        isOvernight: false
      })
    ).toBe('night_ot');
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'adhoc',
        otHours: 0,
        nightOt: 0,
        isNightShift: true,
        isOvernight: false
      })
    ).toBeNull();
  });

  it('assigns overnight OT from otHours and skips a zero allocation', () => {
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'standing',
        otHours: 3,
        nightOt: 0,
        isNightShift: false,
        isOvernight: true
      })
    ).toBe('overnight_ot');
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'standing',
        otHours: 0,
        nightOt: 0,
        isNightShift: false,
        isOvernight: true
      })
    ).toBeNull();
  });

  it('prefers night OT when a shift is both night and overnight', () => {
    expect(
      rosterOtReviewKindForDuty({
        allocationSource: 'adhoc',
        otHours: 3,
        nightOt: 2,
        isNightShift: true,
        isOvernight: true
      })
    ).toBe('night_ot');
  });
});

describe('rosterOtReviewHours', () => {
  it('copies otHours for extra duty and overnight, and nightOt for night', () => {
    expect(rosterOtReviewHours(duty({ allocationSource: 'extra', otHours: 8 }))).toBe(8);
    expect(
      rosterOtReviewHours(
        duty({ isNightShift: true, nightOt: 2, allocationSource: 'adhoc' })
      )
    ).toBe(2);
    expect(
      rosterOtReviewHours(
        duty({ isOvernight: true, otHours: 3, allocationSource: 'standing' })
      )
    ).toBe(3);
    expect(rosterOtReviewHours(duty({}))).toBe(0);
  });
});

describe('dutiesForRosterOtReview', () => {
  it('keeps an extra night shift out of the night register', () => {
    const rows = [
      duty({
        rosterAllocationId: 'extra',
        allocationSource: 'extra',
        otHours: 8,
        isNightShift: true,
        nightOt: 2
      }),
      duty({
        rosterAllocationId: 'night',
        allocationSource: 'adhoc',
        isNightShift: true,
        nightOt: 2
      })
    ];

    expect(dutiesForRosterOtReview(rows, 'extra_duty').map((row) => row.rosterAllocationId)).toEqual([
      'extra'
    ]);
    expect(dutiesForRosterOtReview(rows, 'night_ot').map((row) => row.rosterAllocationId)).toEqual([
      'night'
    ]);
  });
});
