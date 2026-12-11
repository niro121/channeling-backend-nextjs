import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

/** Singleton key — one active hospital timeframe policy. */
export const TIMEFRAME_POLICY_SINGLETON_KEY = 'default';

/** Code defaults until a row exists / matches `lib/helpers/timeframe-policy/timeframe-policy.helper.ts`. */
export const TIMEFRAME_POLICY_DEFAULTS = {
  rosterDayStartMinutes: 7 * 60,
  minRestMinutes: 0,
  timezone: 'Asia/Colombo',
  attributionRule: 'shift_start'
} as const;

export const TIMEFRAME_ATTRIBUTION_RULES = ['shift_start'] as const;
export type TimeframeAttributionRule =
  (typeof TIMEFRAME_ATTRIBUTION_RULES)[number];

export type TimeframePolicyAuditUser = {
  name: string;
  role?: string;
};

/** Fields that define the active policy (stored + history snapshots). */
export type TimeframePolicyValues = {
  rosterDayStartMinutes: number;
  minRestMinutes: number;
  timezone: string;
  attributionRule: string;
  effectiveFrom: string | null;
};

export type TimeframePolicyFormValues = {
  /** HH:mm for the roster day start (derived from minutes). */
  rosterDayStartTime: string;
  minRestMinutes: string;
  effectiveFrom: string;
  changeReason: string;
};

export type TimeframePolicyPayload = {
  rosterDayStartMinutes: number;
  minRestMinutes: number;
  effectiveFrom?: string | null;
  changeReason: string;
};

export type TimeframePolicyServiceRecord = {
  id: string;
  key: string;
  rosterDayStartMinutes: number;
  minRestMinutes: number;
  timezone: string;
  attributionRule: string;
  effectiveFrom: string | null;
  lastChangeReason: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  createdUser: AuthUserSummary | null;
  updatedUser: AuthUserSummary | null;
};

export type TimeframePolicyChangeServiceRecord = {
  id: string;
  policyId: string;
  before: TimeframePolicyValues;
  after: TimeframePolicyValues;
  changeReason: string;
  createdAt: string;
  createdBy: string | null;
  createdUser: AuthUserSummary | null;
};

export type TimeframePolicyUiRecord = {
  id: string | null;
  rosterDayStartMinutes: number;
  minRestMinutes: number;
  timezone: string;
  attributionRule: string;
  effectiveFrom: string | null;
  lastChangeReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  createdByUser: TimeframePolicyAuditUser | null;
  updatedByUser: TimeframePolicyAuditUser | null;
  /** True when values come from code defaults (no DB row yet). */
  isDefault: boolean;
};

export type TimeframePolicyChangeUiRecord = {
  id: string;
  before: TimeframePolicyValues;
  after: TimeframePolicyValues;
  changeReason: string;
  createdAt: string;
  createdByUser: TimeframePolicyAuditUser | null;
};

/** Dry-run counts for a proposed roster-day start (no write). */
export type TimeframePolicyImpactPreview = {
  proposedRosterDayStartMinutes: number;
  currentRosterDayStartMinutes: number;
  /** published + amended duties scanned */
  dutiesScanned: number;
  /** Would fail the one-window rule under the proposed start */
  wouldFailWindow: number;
  /** Roster-day membership would change vs the current start */
  wouldFlipRosterDay: number;
};

export const emptyTimeframePolicyFormValues =
  (): TimeframePolicyFormValues => ({
    rosterDayStartTime: minutesToHhMm(
      TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes
    ),
    minRestMinutes: String(TIMEFRAME_POLICY_DEFAULTS.minRestMinutes),
    effectiveFrom: '',
    changeReason: ''
  });

export const emptyTimeframePolicyUiRecord = (): TimeframePolicyUiRecord => ({
  id: null,
  rosterDayStartMinutes: TIMEFRAME_POLICY_DEFAULTS.rosterDayStartMinutes,
  minRestMinutes: TIMEFRAME_POLICY_DEFAULTS.minRestMinutes,
  timezone: TIMEFRAME_POLICY_DEFAULTS.timezone,
  attributionRule: TIMEFRAME_POLICY_DEFAULTS.attributionRule,
  effectiveFrom: null,
  lastChangeReason: null,
  createdAt: null,
  updatedAt: null,
  createdByUser: null,
  updatedByUser: null,
  isDefault: true
});

/** Minutes from midnight → HH:mm (Asia/Colombo wall clock). */
export function minutesToHhMm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.floor(totalMinutes)));
  const hours = Math.floor(clamped / 60);
  const minutes = clamped % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

/** HH:mm → minutes from midnight, or null if invalid. */
export function hhMmToMinutes(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null;
  }
  return hours * 60 + minutes;
}
