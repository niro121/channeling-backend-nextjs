import {
  ROSTER_OT_HOURS_SOURCE,
  type OvertimeProcessShiftDuty,
  type RosterOtReviewKind
} from '@/types/overtime';

type RosterOtDutySignals = Pick<
  OvertimeProcessShiftDuty,
  | 'allocationSource'
  | 'otHours'
  | 'nightOt'
  | 'isNightShift'
  | 'isOvernight'
>;

/**
 * Which review register owns a published or amended duty.
 * Extra duty wins when the shift type is also night or overnight.
 * A duty that is both night and overnight uses Night OT when nightOt is set,
 * because that figure is stored separately from overnight otHours.
 */
export function rosterOtReviewKindForDuty(
  duty: RosterOtDutySignals
): RosterOtReviewKind | null {
  if (duty.allocationSource === 'extra') return 'extra_duty';
  if (duty.isNightShift && duty.nightOt > 0) return 'night_ot';
  if (duty.isOvernight && duty.otHours > 0) return 'overnight_ot';
  return null;
}

/** Hours the review claim must copy. Zero when the duty is not reviewable. */
export function rosterOtReviewHours(duty: OvertimeProcessShiftDuty): number {
  const kind = duty.reviewKind ?? rosterOtReviewKindForDuty(duty);
  if (!kind) return 0;
  const source = ROSTER_OT_HOURS_SOURCE[kind];
  return source === 'nightOt' ? duty.nightOt : duty.otHours;
}

export function dutiesForRosterOtReview(
  duties: OvertimeProcessShiftDuty[],
  kind: RosterOtReviewKind
): OvertimeProcessShiftDuty[] {
  return duties.filter((duty) => duty.reviewKind === kind);
}
