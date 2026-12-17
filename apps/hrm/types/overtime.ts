import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';

/**
 * Overtime contracts.
 *
 * Roster OT review (locked):
 * - Payable OT hours are approved review claims, not roster fields or
 *   sendToPayroll alone.
 * - Hub + Extra Duty OT + Night OT + Overnight OT.
 * - Day Off / PH and night, meal, overnight, and holiday allowances stay
 *   on their Roster & Shifts screens.
 * - Hours are copied from the roster row at save. The client does not
 *   supply them.
 * - One pending or approved claim per rosterAllocationId across the three
 *   review kinds. Rejected and cancelled claims free the duty.
 * - An extra duty that uses a night or overnight shift type belongs only
 *   to Extra Duty OT.
 *
 * Legacy kinds below stay until the new registers replace Extra Time,
 * Day Off/PH, and Extra Shift Normal. Do not remove them in the contract step.
 */

export const OVERTIME_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'cancelled'
] as const;

export type OvertimeStatus = (typeof OVERTIME_STATUSES)[number];

export const OVERTIME_DECISIONS = ['approve', 'reject', 'cancel'] as const;
export type OvertimeDecision = (typeof OVERTIME_DECISIONS)[number];

/**
 * Live hub kinds. Kept until cutover to the roster OT review registers.
 * New claims use ROSTER_OT_REVIEW_KINDS.
 */
export const OVERTIME_FORM_KINDS = [
  'extra_time',
  'day_off_ph',
  'extra_shift_normal',
  'generic_request'
] as const;

export type OvertimeFormKind = (typeof OVERTIME_FORM_KINDS)[number];

/** Review registers that confirm roster OT hours. */
export const ROSTER_OT_REVIEW_KINDS = [
  'extra_duty',
  'night_ot',
  'overnight_ot'
] as const;

export type RosterOtReviewKind = (typeof ROSTER_OT_REVIEW_KINDS)[number];

export const ROSTER_OT_REVIEW_ROUTES = {
  hub: '/overtime-requests',
  extra_duty: '/overtime-extra-duty',
  night_ot: '/overtime-night',
  overnight_ot: '/overtime-overnight'
} as const;

export const ROSTER_OT_REVIEW_KIND_LABELS: Record<RosterOtReviewKind, string> =
  {
    extra_duty: 'Extra Duty OT',
    night_ot: 'Night OT',
    overnight_ot: 'Overnight OT'
  };

export const ROSTER_OT_REVIEW_CODE_PREFIX: Record<RosterOtReviewKind, string> =
  {
    extra_duty: 'ED',
    night_ot: 'NT',
    overnight_ot: 'ON'
  };

/** A second claim is refused while one of these statuses points at the duty. */
export const ROSTER_OT_BLOCKING_CLAIM_STATUSES = [
  'pending',
  'approved'
] as const;

/**
 * Where each review kind copies its hours from.
 * Extra duty uses otHours only when allocationSource is extra.
 * Overnight uses otHours only on an overnight shift that is not an extra duty.
 */
export const ROSTER_OT_HOURS_SOURCE = {
  extra_duty: 'otHours',
  night_ot: 'nightOt',
  overnight_ot: 'otHours'
} as const satisfies Record<RosterOtReviewKind, 'otHours' | 'nightOt'>;

export const EXTRA_TIME_TIME_TYPES = ['outTime', 'inTime'] as const;
export type ExtraTimeTimeType = (typeof EXTRA_TIME_TIME_TYPES)[number];

/** UI labels for Extra Time `timeType` (stored value stays outTime / inTime). */
export const EXTRA_TIME_TIME_TYPE_LABELS: Record<ExtraTimeTimeType, string> = {
  outTime: 'outTime — After shift end',
  inTime: 'inTime — Before shift start'
};

export const DAY_OFF_PH_TYPES = ['DO', 'PH'] as const;
export type DayOffPhType = (typeof DAY_OFF_PH_TYPES)[number];

/** UI labels for Day Off / PH `shiftType` (stored value stays DO / PH). */
export const DAY_OFF_PH_TYPE_LABELS: Record<DayOffPhType, string> = {
  DO: 'DO — Day off cover',
  PH: 'PH — Public holiday cover'
};

export const OVERTIME_REQUEST_CODE_PREFIX = 'OT';
export const EXTRA_TIME_CODE_PREFIX = 'AET';
export const DAY_OFF_CODE_PREFIX = 'DO';
export const PH_SHIFT_CODE_PREFIX = 'PH';
export const EXTRA_SHIFT_NORMAL_CODE_PREFIX = 'ES';

export type OvertimeFilterOption = {
  id: string;
  name: string;
};

export type OvertimeListFilters = {
  staffId?: string;
  approverId?: string;
  fromDate?: string;
  toDate?: string;
  status?: OvertimeStatus | string;
};

export type ExtraTimeListFilters = OvertimeListFilters;

/** Shared approve / reject / cancel payload for hub workflow (Phase 2+). */
export type OvertimeDecisionPayload = {
  decision: OvertimeDecision;
  /** Required for reject/cancel in services; optional approve note. */
  decisionComment?: string | null;
  /** Defaults to the acting user when omitted. */
  approverId?: string | null;
};

/** Allocation snapshot returned by the roster OT loader. */
export type OvertimeProcessShiftDuty = {
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftLabel: string;
  shiftStart: string;
  shiftEnd: string;
  hours: number;
  otHours: number;
  nightOt: number;
  isNightShift: boolean;
  isOvernight: boolean;
  roster: string;
  department: string;
  unit: string;
  isLeave: boolean;
  allocationSource: string;
  holidayId: string | null;
  holidayName: string | null;
  status: string;
  /** Which review register owns this duty. Null when it has no OT hours to confirm. */
  reviewKind: RosterOtReviewKind | null;
};

export type OvertimeProcessStaffShiftResult = {
  staffId: string;
  shiftDate: string;
  /** Civil-day duties for the staff member (may be empty). */
  duties: OvertimeProcessShiftDuty[];
  weeklyOff: boolean;
  onApprovedLeave: boolean;
  /** Gazetted holiday name when the date is a public holiday. */
  holidayName: string | null;
  holidayId: string | null;
};

/** Hub row shape (union of form kinds) — Phase 2 UI. */
export type OvertimeHubItem = {
  id: string;
  kind: OvertimeFormKind;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  departmentOrRoster: string;
  otDate: string;
  hours: number;
  reason: string;
  status: OvertimeStatus | string;
  approverId: string;
  approverName: string;
  decisionComment: string;
  createdAt: string;
  updatedAt: string;
};

export type OvertimeHubSummary = {
  pending: number;
  approvedMonth: number;
  totalHours: number;
  /** Placeholder until payroll rates exist. */
  costLabel: string;
};

export type GetOvertimeHubParams = {
  status?: OvertimeStatus | 'all' | string;
  kind?: OvertimeFormKind | 'all' | string;
  staffId?: string;
  fromDate?: string;
  toDate?: string;
  page?: string;
  limit?: string;
};

/** Shared status filter options for OT registers + hub. */
export const OVERTIME_STATUS_FILTER_OPTIONS: OvertimeFilterOption[] = [
  { id: 'pending', name: 'Pending' },
  { id: 'approved', name: 'Approved' },
  { id: 'rejected', name: 'Rejected' },
  { id: 'cancelled', name: 'Cancelled' }
];

export const OVERTIME_HUB_KIND_FILTER_OPTIONS: OvertimeFilterOption[] = [
  { id: 'extra_time', name: 'Extra Time' },
  { id: 'day_off_ph', name: 'Day Off / PH' },
  { id: 'extra_shift_normal', name: 'Extra Shift' }
];

export const OVERTIME_FORM_KIND_LABELS: Record<OvertimeFormKind, string> = {
  extra_time: 'Extra Time',
  day_off_ph: 'Day Off / PH',
  extra_shift_normal: 'Extra Shift',
  generic_request: 'OT Request'
};

export type ExtraTimeRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  rosterAllocationId: string;
  shiftId: string;
  shiftTypeId: string;
  shiftLabel: string;
  shiftStart: string;
  shiftEnd: string;
  timeType: ExtraTimeTimeType;
  fromAt: string;
  toAt: string;
  hours: number;
  approverId: string;
  approverName: string;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  createdByPosition?: string;
  updatedByName: string;
  updatedByPosition?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
};

export type ExtraTimePayload = {
  staffId: string;
  shiftDate: Date;
  rosterAllocationId?: string | null;
  shiftId?: string | null;
  shiftTypeId?: string | null;
  shiftLabel?: string | null;
  shiftStart?: string | null;
  shiftEnd?: string | null;
  timeType: ExtraTimeTimeType;
  fromAt: Date;
  toAt: Date;
  approverId?: string | null;
  comment?: string | null;
};

export type GetExtraTimeParams = ExtraTimeListFilters & {
  page?: string;
  limit?: string;
};

export type ExtraDutyRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  department: string;
  shiftDate: string;
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftLabel: string;
  shiftStart: string;
  shiftEnd: string;
  hours: number;
  approverId: string;
  approverName: string;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
};

/** Client payload. Hours are copied from the roster extra duty and are not accepted here. */
export type ExtraDutyPayload = {
  staffId: string;
  shiftDate: Date;
  rosterAllocationId: string;
  approverId?: string | null;
  comment?: string | null;
};

export type GetExtraDutyParams = OvertimeListFilters & {
  page?: string;
  limit?: string;
};

export type NightOtRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  department: string;
  shiftDate: string;
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftLabel: string;
  shiftStart: string;
  shiftEnd: string;
  hours: number;
  approverId: string;
  approverName: string;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
};

/** Client payload. Hours are copied from roster nightOt and are not accepted here. */
export type NightOtPayload = {
  staffId: string;
  shiftDate: Date;
  rosterAllocationId: string;
  approverId?: string | null;
  comment?: string | null;
};

export type GetNightOtParams = OvertimeListFilters & {
  page?: string;
  limit?: string;
};

export type OvernightOtRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  department: string;
  shiftDate: string;
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftLabel: string;
  shiftStart: string;
  shiftEnd: string;
  hours: number;
  approverId: string;
  approverName: string;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  updatedByName: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
};

/** Client payload. Hours are copied from roster otHours and are not accepted here. */
export type OvernightOtPayload = {
  staffId: string;
  shiftDate: Date;
  rosterAllocationId: string;
  approverId?: string | null;
  comment?: string | null;
};

export type GetOvernightOtParams = OvertimeListFilters & {
  page?: string;
  limit?: string;
};

export type DayOffPhRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  rosterAllocationId: string;
  holidayId: string;
  shiftType: DayOffPhType | string;
  shiftStart: string;
  shiftEnd: string;
  fromAt: string;
  toAt: string;
  hours: number;
  approverId: string;
  approverName: string;
  approvedAt: string | null;
  approvedDate: string | null;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  createdByPosition?: string;
  updatedByName: string;
  updatedByPosition?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
};

export type DayOffPhPayload = {
  staffId: string;
  shiftDate: Date;
  shiftType: DayOffPhType;
  rosterAllocationId?: string | null;
  holidayId?: string | null;
  shiftStart?: string | null;
  shiftEnd?: string | null;
  fromAt: Date;
  toAt: Date;
  approverId?: string | null;
  approvedDate?: Date | null;
  comment?: string | null;
};

export type GetDayOffPhParams = OvertimeListFilters & {
  page?: string;
  limit?: string;
};

export type ExtraShiftNormalRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  roster: string;
  rosterAllocationId: string;
  shiftTypeId: string;
  shiftTypeLabel: string;
  shiftStart: string;
  shiftEnd: string;
  fromAt: string;
  toAt: string;
  hours: number;
  approverId: string;
  approverName: string;
  approvedAt: string | null;
  approvedDate: string | null;
  comment: string;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  createdByPosition?: string;
  updatedByName: string;
  updatedByPosition?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
};

export type ExtraShiftNormalPayload = {
  staffId: string;
  shiftDate: Date;
  rosterAllocationId?: string | null;
  shiftTypeId?: string | null;
  shiftTypeLabel?: string | null;
  shiftStart?: string | null;
  shiftEnd?: string | null;
  fromAt: Date;
  toAt: Date;
  approverId?: string | null;
  approvedDate?: Date | null;
  comment?: string | null;
};

export type GetExtraShiftNormalParams = OvertimeListFilters & {
  page?: string;
  limit?: string;
};

export type OvertimeRequestRecord = {
  id: string;
  formNumber: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  department: string;
  otDate: string;
  hours: number;
  reason: string;
  approverId: string;
  approverName: string;
  approvedAt: string | null;
  decisionComment: string;
  status: OvertimeStatus | string;
  createdByName: string;
  createdByPosition?: string;
  updatedByName: string;
  updatedByPosition?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
};

export type OvertimeRequestPayload = {
  staffId: string;
  otDate: Date;
  hours: number;
  reason?: string | null;
  department?: string | null;
  approverId?: string | null;
};
