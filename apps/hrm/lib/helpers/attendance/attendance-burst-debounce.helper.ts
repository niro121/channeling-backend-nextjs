/**
 * Duplicate-burst debounce for device punch ingest.
 *
 * Same `externalPunchId` is already idempotent. This covers the case where one
 * physical tap emits several distinct vendor event ids within a short window.
 *
 * Default window: 5s. Set ATTENDANCE_INGEST_BURST_DEBOUNCE_MS=0 to disable.
 */

const DEFAULT_BURST_DEBOUNCE_MS = 5000;

function readNonNegativeInt(raw: string | undefined, fallback: number): number {
  if (raw == null || !raw.trim()) return fallback;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** Debounce window in ms. `0` disables burst suppression. */
export function getAttendanceBurstDebounceMs(): number {
  return readNonNegativeInt(
    process.env.ATTENDANCE_INGEST_BURST_DEBOUNCE_MS,
    DEFAULT_BURST_DEBOUNCE_MS
  );
}

/** True when |a − b| is within the inclusive window. */
export function isWithinBurstWindow(
  a: Date,
  b: Date,
  windowMs: number
): boolean {
  if (windowMs <= 0) return false;
  return Math.abs(a.getTime() - b.getTime()) <= windowMs;
}

/**
 * Whether a new device punch should be suppressed as a burst duplicate.
 * Import/manual sources are never burst-suppressed.
 */
export function shouldSuppressBurstPunch(input: {
  source: string;
  windowMs: number;
  candidatePunchedAt: Date;
  recentPunchedAt: Date | null | undefined;
}): boolean {
  if (input.source !== 'device') return false;
  if (input.windowMs <= 0) return false;
  if (!input.recentPunchedAt) return false;
  return isWithinBurstWindow(
    input.candidatePunchedAt,
    input.recentPunchedAt,
    input.windowMs
  );
}

/** Inclusive punchedAt range used to look up a prior punch for the same device+RFID. */
export function burstLookupRange(
  punchedAt: Date,
  windowMs: number
): { from: Date; to: Date } | null {
  if (windowMs <= 0) return null;
  return {
    from: new Date(punchedAt.getTime() - windowMs),
    to: new Date(punchedAt.getTime() + windowMs)
  };
}
