/**
 * Pure Shift Roster day rules (no Prisma, no React).
 * Shared by server services and the grid so both sides agree on the same outcome.
 */

import { colomboCivilDayUtc } from '@/lib/helpers/attendance/attendance-timezone.helper';
import type {
  AllocateRangeDayStatus,
  AllocateRangeMode
} from '@/types/roster';

const WEEKDAY_IDS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
] as const;

/**
 * True when the civil day (UTC midnight, the RosterAllocation.date convention)
 * is the standing weekly off day. Empty or unknown ids are never weekly off.
 */
export function isWeeklyOffOnCivilDay(
  weeklyOffDay: string | null | undefined,
  civilDayUtc: Date
): boolean {
  const id = (weeklyOffDay ?? '').trim().toLowerCase();
  if (!id) return false;
  return WEEKDAY_IDS[civilDayUtc.getUTCDay()] === id;
}

export type FillDayDecision =
  | 'write'
  | 'skip_holiday'
  | 'skip_occupied'
  | 'skip_weekly_off';

/**
 * Fill / Auto Assign / Copy decision for one staff × day candidate.
 * Holiday is checked first to match the original Fill report counts.
 * Approved leave does NOT skip: the template chip is written and flagged as leave.
 */
export function decideFillDay(input: {
  holidayBlocked: boolean;
  occupied: boolean;
  weeklyOff: boolean;
}): FillDayDecision {
  if (input.holidayBlocked) return 'skip_holiday';
  if (input.occupied) return 'skip_occupied';
  if (input.weeklyOff) return 'skip_weekly_off';
  return 'write';
}

/**
 * The Manage Roster code a staff member belongs to.
 * Active assignment's roster first, then the employment roster.
 * Manage Roster codes are upper-cased; legacy placeholders with "_" are kept.
 */
export function pickHomeRosterCode(input: {
  assignmentRoster?: string | null;
  employmentRoster?: string | null;
}): string {
  const raw =
    (input.assignmentRoster ?? '').trim() ||
    (input.employmentRoster ?? '').trim();
  if (!raw) return '';
  return raw.includes('_') ? raw : raw.toUpperCase();
}

/**
 * OT is derived, not typed: an extra duty's hours are OT.
 * Template and manual duties carry no Shift Roster OT.
 */
export function derivedOtHours(input: {
  allocationSource: string | null | undefined;
  hours: number;
}): number {
  return input.allocationSource === 'extra' ? input.hours : 0;
}

export type ExtraDutyAvailability =
  | { ok: true }
  | { ok: false; reason: string };

/**
 * Whether "+ Extra duty" can be offered on a cell.
 * Order matters: the first failing rule is the reason shown to the user.
 */
export function extraDutyAvailability(input: {
  published: boolean;
  onApprovedLeave: boolean;
  hasHomeRoster: boolean;
  holidayName: string | null;
  worksThroughShiftCount: number;
  rosterUsed: number;
  rosterLimit: number;
  rosterCode: string;
}): ExtraDutyAvailability {
  if (input.published) {
    return {
      ok: false,
      reason: 'Published period: use Roster Amendments → Extra Duty.'
    };
  }
  if (input.onApprovedLeave) {
    return {
      ok: false,
      reason: 'On approved leave. Cancel the leave in Leave Applications to roster a duty.'
    };
  }
  if (!input.hasHomeRoster) {
    return {
      ok: false,
      reason: 'No Manage Roster for this staff member. Assign one before adding an extra duty.'
    };
  }
  if (input.holidayName && input.worksThroughShiftCount === 0) {
    return {
      ok: false,
      reason: `Gazetted holiday (${input.holidayName}): only Public Holiday duties run here.`
    };
  }
  if (input.rosterUsed >= input.rosterLimit) {
    return {
      ok: false,
      reason: `Limit ${input.rosterLimit} shift(s) per day reached under “${input.rosterCode}”.`
    };
  }
  return { ok: true };
}

/**
 * Whether Shift Roster may replace or remove this duty from the grid.
 * Only drafts with no Public Holiday, Night or Overnight data are Shift Roster's.
 * Published and amended duties belong to Roster Amendments; the other modules
 * write their own fields onto the same row, so those rows are read-only here.
 */
export function isShiftRosterDutyEditable(input: {
  status: string | null | undefined;
  holidayId?: string | null;
  nightHours?: number | null;
  startAt?: Date | string | null;
}): boolean {
  if ((input.status ?? '') !== 'draft') return false;
  if (input.holidayId) return false;
  if (input.nightHours != null) return false;
  if (input.startAt) return false;
  return true;
}

export type DutyOwnerModule =
  | 'roster_amendments'
  | 'public_holiday'
  | 'night'
  | 'overnight';

/** Which module owns a duty that Shift Roster cannot change (null when editable here). */
export function dutyOwnerModule(input: {
  status: string | null | undefined;
  holidayId?: string | null;
  nightHours?: number | null;
  startAt?: Date | string | null;
}): DutyOwnerModule | null {
  if (isShiftRosterDutyEditable(input)) return null;
  if (input.status === 'published' || input.status === 'amended') {
    return 'roster_amendments';
  }
  if (input.holidayId) return 'public_holiday';
  if (input.nightHours != null) return 'night';
  if (input.startAt) return 'overnight';
  return 'roster_amendments';
}

export type StandingPlanCandidate = {
  /** Civil dates as yyyy-MM-dd so server and tests never depend on a time zone. */
  effectiveFromIso: string;
  effectiveToIso: string | null;
  weeklyOffDay: string | null | undefined;
  rotationPattern: string | null | undefined;
  shiftActive: boolean;
  id?: string;
  shiftTypeId?: string;
  /** "HH:mm-HH:mm"; orders the listed plans by start time. */
  timeRange?: string;
};

function plansDay(
  assignment: StandingPlanCandidate,
  dayIso: string,
  civilDay: Date
): boolean {
  if ((assignment.rotationPattern ?? 'fixed') !== 'fixed') return false;
  if (!assignment.shiftActive) return false;
  if (assignment.effectiveFromIso > dayIso) return false;
  if (assignment.effectiveToIso && assignment.effectiveToIso < dayIso) {
    return false;
  }
  return !isWeeklyOffOnCivilDay(assignment.weeklyOffDay, civilDay);
}

/**
 * Every standing assignment that plans a duty on the day, in start-time order.
 * Mirrors what Fill generates: active Fixed assignment, inside its dates, not the
 * assignment's weekly off, and the shift type still active. The home roster's
 * shifts-per-day limit does not hide any of them; the grid disables what is over it.
 */
export function listPlannedAssignmentsForDay<T extends StandingPlanCandidate>(input: {
  dayIso: string;
  assignments: T[];
}): T[] {
  const civilDay = new Date(`${input.dayIso}T00:00:00.000Z`);
  return input.assignments
    .filter((assignment) => plansDay(assignment, input.dayIso, civilDay))
    .sort(
      (a, b) =>
        (a.timeRange ?? '').localeCompare(b.timeRange ?? '') ||
        a.effectiveFromIso.localeCompare(b.effectiveFromIso) ||
        (a.id ?? '').localeCompare(b.id ?? '')
    );
}

/**
 * One standing assignment that plans the day, or null. When several cover it the
 * one that started most recently wins. Used where a single label is enough
 * (the Allocate Shift "planned by" hint); the grid lists them all.
 */
export function pickPlannedAssignmentForDay<T extends StandingPlanCandidate>(input: {
  dayIso: string;
  assignments: T[];
}): T | null {
  let best: T | null = null;
  for (const assignment of listPlannedAssignmentsForDay(input)) {
    if (!best || assignment.effectiveFromIso > best.effectiveFromIso) {
      best = assignment;
    }
  }
  return best;
}

/**
 * True when the duty's Colombo civil day falls inside the standing assignment,
 * including both boundary days. Assignment dates may be local midnight (18:30
 * the previous UTC day) or already UTC midnight; both are read as Colombo days.
 */
export function isDutyInsideStandingWindow(input: {
  dutyDate: Date;
  effectiveFrom: Date;
  effectiveTo?: Date | null;
}): boolean {
  const duty = colomboCivilDayUtc(input.dutyDate);
  const from = colomboCivilDayUtc(input.effectiveFrom);
  if (duty < from) return false;
  if (input.effectiveTo) {
    const to = colomboCivilDayUtc(input.effectiveTo);
    if (duty > to) return false;
  }
  return true;
}

export type AllocateRangeDayClass = {
  status: AllocateRangeDayStatus;
  /** The manager may tick this day. */
  selectable: boolean;
  /** Ticked when the preview first opens. */
  defaultSelected: boolean;
  /** Short reason shown next to the day. Empty for a plain "will be created" day. */
  reason: string;
};

/**
 * Status of one day in the header "Allocate Shift" range preview.
 * The first matching rule wins, so the reason is the most blocking one.
 *
 * - Standing (from a shift assignment): weekly off days are skipped like Fill does, and
 *   approved leave still writes the template chip flagged as leave.
 * - Ad-hoc: approved leave is a hard block, weekly off days can be ticked on purpose
 *   (they start unticked), and a day a standing assignment already plans starts unticked.
 */
export function classifyAllocateRangeDay(input: {
  mode: AllocateRangeMode;
  /** Standing only: the day is outside the assignment's dates. */
  outsideWindow?: boolean;
  published: boolean;
  occupied: boolean;
  holidayBlocked: boolean;
  holidayName?: string | null;
  weeklyOff: boolean;
  onApprovedLeave: boolean;
  /** Ad-hoc only: code of the standing assignment that already plans this day. */
  coveredByAssignmentCode?: string | null;
}): AllocateRangeDayClass {
  const blocked = (
    status: AllocateRangeDayStatus,
    reason: string
  ): AllocateRangeDayClass => ({
    status,
    selectable: false,
    defaultSelected: false,
    reason
  });

  if (input.mode === 'standing' && input.outsideWindow) {
    return blocked('outside_window', 'Outside the assignment dates');
  }
  if (input.published) {
    return blocked('published', 'Published period: use Roster Amendments');
  }
  if (input.occupied) {
    return blocked('occupied', 'Already has a duty');
  }
  if (input.holidayBlocked) {
    return blocked(
      'holiday',
      input.holidayName
        ? `Gazetted holiday (${input.holidayName}): Public Holiday Shifts owns it`
        : 'Gazetted holiday: Public Holiday Shifts owns it'
    );
  }
  if (input.mode === 'adhoc' && input.onApprovedLeave) {
    return blocked('on_leave', 'Approved leave covers this day');
  }
  if (input.weeklyOff) {
    if (input.mode === 'standing') {
      return blocked('weekly_off', 'Weekly off: skipped');
    }
    return {
      status: 'weekly_off',
      selectable: true,
      defaultSelected: false,
      reason: 'Weekly off: tick to allocate anyway'
    };
  }
  if (input.mode === 'adhoc' && input.coveredByAssignmentCode) {
    return {
      status: 'covered_by_standing',
      selectable: true,
      defaultSelected: false,
      reason: `Planned by ${input.coveredByAssignmentCode}: use "From shift assignment" instead`
    };
  }
  if (input.onApprovedLeave) {
    return {
      status: 'create_on_leave',
      selectable: true,
      defaultSelected: true,
      reason: 'Approved leave: written and flagged as leave'
    };
  }
  return {
    status: 'create',
    selectable: true,
    defaultSelected: true,
    reason: ''
  };
}

/** Shift types the Extra Duty sheet may offer on a given day. */
export function shiftTypesAllowedForExtra<
  T extends { holidayMode?: string | null }
>(shiftTypes: T[], isHoliday: boolean): T[] {
  if (!isHoliday) return shiftTypes;
  return shiftTypes.filter((shift) => shift.holidayMode === 'works_through');
}
