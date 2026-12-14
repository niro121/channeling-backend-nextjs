/**
 * Pure lateness rule shared by the attendance day rules, the fingerprint verification
 * (server and client) and any other screen that shows a late arrival.
 *
 * Measured from the shift start:
 * - on_time: up to start + grace period
 * - late (minor): after the grace period, up to the late threshold
 * - late_major: after the late threshold
 *
 * When the late threshold is 0 (not configured, e.g. older shift types) there is no
 * major tier and every late arrival is `late`.
 */
export type LatenessLevel = 'on_time' | 'late' | 'late_major';

export function lateLevelFromMinutes(input: {
  /** Minutes between the shift start and the first punch-in (negative = early). */
  minutesAfterStart: number;
  graceMinutes: number;
  lateThresholdMinutes: number;
}): LatenessLevel {
  const grace = Math.max(0, input.graceMinutes || 0);
  if (input.minutesAfterStart <= grace) return 'on_time';

  const majorAfter = Math.max(0, input.lateThresholdMinutes || 0);
  if (majorAfter <= 0) return 'late';

  return input.minutesAfterStart > Math.max(majorAfter, grace)
    ? 'late_major'
    : 'late';
}
