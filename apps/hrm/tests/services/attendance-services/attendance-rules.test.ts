import { describe, expect, it } from 'vitest';
import {
  classifyAttendanceDay,
  latenessLevel,
  type ShiftRuleInput
} from '@/services/attendance-services/attendance-rules.service';
import { lateLevelFromMinutes } from '@/lib/helpers/attendance/attendance-lateness.helper';

// Asia/Colombo is UTC+05:30 with no DST. Helper: Colombo wall time on 2026-12-01 -> instant.
function colombo(hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const utcMinutes = h! * 60 + m! - 330;
  const d = new Date('2026-12-01T00:00:00.000Z');
  return new Date(d.getTime() + utcMinutes * 60_000);
}

const DAY_SHIFT: ShiftRuleInput = {
  startTime: '07:00',
  endTime: '15:00',
  graceMinutes: 10,
  lateThresholdMinutes: 15,
  earlyExitThresholdMinutes: 10,
  isOvernight: false
};

describe('lateLevelFromMinutes', () => {
  const base = { graceMinutes: 10, lateThresholdMinutes: 15 };

  it('is on time up to and including the grace period', () => {
    expect(lateLevelFromMinutes({ ...base, minutesAfterStart: -30 })).toBe('on_time');
    expect(lateLevelFromMinutes({ ...base, minutesAfterStart: 10 })).toBe('on_time');
  });

  it('is late after grace, up to and including the late threshold', () => {
    expect(lateLevelFromMinutes({ ...base, minutesAfterStart: 11 })).toBe('late');
    expect(lateLevelFromMinutes({ ...base, minutesAfterStart: 15 })).toBe('late');
  });

  it('is late_major after the late threshold', () => {
    expect(lateLevelFromMinutes({ ...base, minutesAfterStart: 16 })).toBe('late_major');
  });

  it('has no major tier when the late threshold is 0', () => {
    const noMajor = { graceMinutes: 10, lateThresholdMinutes: 0 };
    expect(lateLevelFromMinutes({ ...noMajor, minutesAfterStart: 11 })).toBe('late');
    expect(lateLevelFromMinutes({ ...noMajor, minutesAfterStart: 240 })).toBe('late');
  });
});

describe('latenessLevel (07:00 shift, grace 10, late threshold 15)', () => {
  it('07:10 is on time', () => {
    expect(latenessLevel(colombo('07:10'), DAY_SHIFT)).toBe('on_time');
  });

  it('07:11 and 07:15 are late', () => {
    expect(latenessLevel(colombo('07:11'), DAY_SHIFT)).toBe('late');
    expect(latenessLevel(colombo('07:15'), DAY_SHIFT)).toBe('late');
  });

  it('07:16 is late (major)', () => {
    expect(latenessLevel(colombo('07:16'), DAY_SHIFT)).toBe('late_major');
  });

  it('threshold 0 gives late only, never late (major)', () => {
    const shift = { ...DAY_SHIFT, lateThresholdMinutes: 0 };
    expect(latenessLevel(colombo('07:30'), shift)).toBe('late');
    expect(latenessLevel(colombo('09:00'), shift)).toBe('late');
  });

  it('overnight shift: an after-midnight punch is not late against the evening start', () => {
    const night: ShiftRuleInput = {
      startTime: '22:00',
      endTime: '06:00',
      graceMinutes: 10,
      lateThresholdMinutes: 15,
      earlyExitThresholdMinutes: 0,
      isOvernight: true
    };
    expect(latenessLevel(colombo('01:00'), night)).toBe('on_time');
    expect(latenessLevel(colombo('22:12'), night)).toBe('late');
    expect(latenessLevel(colombo('22:20'), night)).toBe('late_major');
  });
});

describe('classifyAttendanceDay', () => {
  const punches = (inAt: string, outAt: string) => [
    { punchedAt: colombo(inAt), direction: 'in' },
    { punchedAt: colombo(outAt), direction: 'out' }
  ];

  it('sets late_major status for a major late arrival', () => {
    const result = classifyAttendanceDay({
      punches: punches('07:16', '15:00'),
      isLeave: false,
      hasRoster: true,
      shift: DAY_SHIFT
    });
    expect(result.status).toBe('late_major');
    expect(result.flags).not.toContain('early_exit');
  });

  it('sets late status for a minor late arrival', () => {
    const result = classifyAttendanceDay({
      punches: punches('07:12', '15:00'),
      isLeave: false,
      hasRoster: true,
      shift: DAY_SHIFT
    });
    expect(result.status).toBe('late');
  });

  it('keeps present for an on-time arrival', () => {
    const result = classifyAttendanceDay({
      punches: punches('07:05', '15:00'),
      isLeave: false,
      hasRoster: true,
      shift: DAY_SHIFT
    });
    expect(result.status).toBe('present');
  });
});

describe('early exit', () => {
  const exitAt = (outAt: string, threshold: number) =>
    classifyAttendanceDay({
      punches: [
        { punchedAt: colombo('07:00'), direction: 'in' },
        { punchedAt: colombo(outAt), direction: 'out' }
      ],
      isLeave: false,
      hasRoster: true,
      shift: { ...DAY_SHIFT, earlyExitThresholdMinutes: threshold }
    });

  it('threshold 0: any departure before the shift end is an early exit', () => {
    expect(exitAt('14:59', 0).flags).toContain('early_exit');
  });

  it('threshold 0: leaving exactly at the shift end is not an early exit', () => {
    expect(exitAt('15:00', 0).flags).not.toContain('early_exit');
  });

  it('threshold 10: leaving 10 minutes before the end is allowed, 11 is early', () => {
    expect(exitAt('14:50', 10).flags).not.toContain('early_exit');
    expect(exitAt('14:49', 10).flags).toContain('early_exit');
  });
});
