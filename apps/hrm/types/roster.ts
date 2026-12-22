import type { AuthUserSummary } from '@/lib/helpers/resolve-auth-users.helper';
import type { HolidayTypeId } from '@/types/holiday-calendar';

/** `generateRecordCode('SHF')` → SHF-1 */
export const SHIFT_TYPE_CODE_PREFIX = 'SHF';
/** `generateRecordCode('SA')` → SA-1 */
export const SHIFT_ASSIGNMENT_CODE_PREFIX = 'SA';
/** `generateRecordCode('SR')` → SR-1 */
export const SHIFT_ROSTER_CODE_PREFIX = 'SR';
/** `generateRecordCode('RA')` → RA-1 */
export const ROSTER_AMENDMENT_CODE_PREFIX = 'RA';
/** `generateRecordCode('HOL')` → HOL-1 */
export const HOLIDAY_CALENDAR_CODE_PREFIX = 'HOL';

export const SHIFT_TYPE_STATUSES = ['active', 'inactive'] as const;
export type ShiftTypeStatus = (typeof SHIFT_TYPE_STATUSES)[number];

export const SHIFT_ASSIGNMENT_STATUSES = [
  'active',
  'pending',
  'inactive'
] as const;
export type ShiftAssignmentStatus = (typeof SHIFT_ASSIGNMENT_STATUSES)[number];

export const SHIFT_ROSTER_PERIOD_STATUSES = ['draft', 'published'] as const;
export type ShiftRosterPeriodStatus =
  (typeof SHIFT_ROSTER_PERIOD_STATUSES)[number];

export const ROSTER_ALLOCATION_STATUSES = [
  'draft',
  'published',
  'amended'
] as const;
export type RosterAllocationStatus = (typeof ROSTER_ALLOCATION_STATUSES)[number];

export const ROSTER_AMENDMENT_STATUSES = [
  'draft',
  'pending_approval',
  'approved',
  'rejected'
] as const;
export type RosterAmendmentStatus = (typeof ROSTER_AMENDMENT_STATUSES)[number];

export const ROSTER_AMENDMENT_TYPES = [
  'shift_change',
  'shift_swap',
  'staff_replacement',
  'duty_cancellation',
  'location_change',
  'extra_duty'
] as const;
export type RosterAmendmentType = (typeof ROSTER_AMENDMENT_TYPES)[number];

export const DUTY_ATTENDANCE_VALUES = ['present', 'late', 'absent'] as const;
export type DutyAttendance = (typeof DUTY_ATTENDANCE_VALUES)[number];

export const DUTY_ATTENDANCE_OPTIONS: RosterFilterOption[] = [
  { id: 'present', name: 'Present' },
  { id: 'late', name: 'Late' },
  { id: 'absent', name: 'Absent' }
];

export const DUTY_ALLOCATION_STATUS_OPTIONS: RosterFilterOption[] =
  ROSTER_ALLOCATION_STATUSES.map((id) => ({
    id,
    name: id === 'draft' ? 'Draft' : id === 'published' ? 'Published' : 'Amended'
  }));

export const OVERNIGHT_ALLOCATION_DATES = ['shift_start', 'shift_end', 'split_both'] as const;
export type OvernightAllocationDate =
  (typeof OVERNIGHT_ALLOCATION_DATES)[number];

export const HOLIDAY_PAY_RATES = ['1.50', '2.00', '2.50'] as const;
export type HolidayPayRate = (typeof HOLIDAY_PAY_RATES)[number];
export const DEFAULT_HOLIDAY_PAY_RATE: HolidayPayRate = '2.00';

export type RosterFilterOption = {
  id: string;
  name: string;
};

export const SHIFT_TYPE_STATUS_OPTIONS: RosterFilterOption[] = [
  { id: 'active', name: 'Active' },
  { id: 'inactive', name: 'Inactive' }
];

export const ROSTER_YES_NO_OPTIONS: RosterFilterOption[] = [
  { id: 'yes', name: 'Yes' },
  { id: 'no', name: 'No' }
];

export type RosterAuditFields = {
  createdAt: string;
  updatedAt: string;
  createdBy?: string | null;
  updatedBy?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
};

/* ---------------------------------
Shift Type
--------------------------------- */

/**
 * Holiday handling per shift type (mandatory on the form).
 * - observes: holidays are off; Auto Assign skips them; manual duties on a holiday
 *   must go through Public Holiday Shifts (only when Public Holiday Eligible is on).
 * - works_through: treated like any normal day (hospital/nursing); no PH eligibility.
 */
export const HOLIDAY_MODES = ['observes', 'works_through'] as const;
export type HolidayMode = (typeof HOLIDAY_MODES)[number];

export type ShiftTypeRecord = RosterAuditFields & {
  id: string;
  code: string;
  name: string;
  chipLabel: string | null;
  startTime: string;
  endTime: string;
  breakMinutes: number;
  durationHours: number;
  graceMinutes: number;
  lateThresholdMinutes: number;
  earlyExitThresholdMinutes: number;
  isNightShift: boolean;
  isOvernight: boolean;
  holidayEligible: boolean;
  holidayMode: HolidayMode | string;
  status: ShiftTypeStatus | string;
  /**
   * True when assignments, allocations or amendments use this type. Start and
   * end times are locked while it is true. Set by the list and by-id queries.
   */
  inUse?: boolean;
};

export type ShiftTypePayload = {
  name: string;
  chipLabel?: string | null;
  startTime: string;
  endTime: string;
  breakMinutes?: number;
  durationHours?: number;
  graceMinutes?: number;
  lateThresholdMinutes?: number;
  earlyExitThresholdMinutes?: number;
  isNightShift?: boolean;
  isOvernight?: boolean;
  holidayEligible?: boolean;
  holidayMode?: HolidayMode | string;
  status?: ShiftTypeStatus | string;
};

export type GetShiftTypesParams = {
  page?: string;
  limit?: string;
  search?: string;
  code?: string;
  name?: string;
  status?: string;
  nightShift?: string;
  overnight?: string;
  holidayEligible?: string;
  holidayMode?: string;
};

export type ShiftTypeFormValues = {
  code: string;
  name: string;
  startTime: string;
  endTime: string;
  breakMinutes: string;
  durationHours: string;
  graceMinutes: string;
  lateThresholdMinutes: string;
  earlyExitThresholdMinutes: string;
  isOvernight: boolean;
  isNightShift: boolean;
  holidayEligible: boolean;
  holidayMode: HolidayMode;
  isActive: boolean;
};

export type ShiftTypeSummary = {
  total: number;
  active: number;
  nightOrOvernight: number;
  holidayEligible: number;
};

export type ShiftTypeHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

/* ---------------------------------
Shift Assignment (standing rule)
--------------------------------- */

export type ShiftAssignmentRecord = RosterAuditFields & {
  id: string;
  code: string;
  staffId: string;
  shiftTypeId: string;
  manageRosterId: string;
  staffCode: string;
  staffName: string;
  /** Display name of the Manage Roster department (roster department). */
  department: string;
  unit: string;
  designation: string;
  rotationPattern: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  weeklyOffDay: string;
  autoAssign: boolean;
  status: ShiftAssignmentStatus | string;
  shiftTypeName?: string;
  manageRosterCode?: string;
  manageRosterName?: string;
  /** Roster duties created from this standing assignment (`staffShiftAssignmentId`). */
  dutyCount?: number;
};

export type ShiftAssignmentPayload = {
  staffId: string;
  shiftTypeId: string;
  manageRosterId: string;
  rotationPattern?: string | null;
  effectiveFrom: Date | string;
  effectiveTo?: Date | string | null;
  weeklyOffDay?: string | null;
  autoAssign?: boolean;
  status?: ShiftAssignmentStatus | string;
};

export const SHIFT_ASSIGNMENT_ROTATION_PATTERNS = [
  { id: 'fixed', name: 'Fixed' },
  { id: '2-shift', name: '2-Shift Rotation' },
  { id: '3-shift', name: '3-Shift Rotation' },
  { id: '4-on-2-off', name: '4 On 2 Off' },
  { id: 'weekly', name: 'Weekly Rotation' },
  { id: 'custom', name: 'Custom' }
] as const;

export const SHIFT_ASSIGNMENT_WEEKLY_OFF_DAYS = [
  { id: 'monday', name: 'Monday' },
  { id: 'tuesday', name: 'Tuesday' },
  { id: 'wednesday', name: 'Wednesday' },
  { id: 'thursday', name: 'Thursday' },
  { id: 'friday', name: 'Friday' },
  { id: 'saturday', name: 'Saturday' },
  { id: 'sunday', name: 'Sunday' }
] as const;

export const SHIFT_ASSIGNMENT_STATUS_OPTIONS: RosterFilterOption[] = [
  { id: 'active', name: 'Active' },
  { id: 'pending', name: 'Pending' },
  { id: 'inactive', name: 'Inactive' }
];

export type ShiftAssignmentFormValues = {
  /** ManageRoster.id (ObjectId FK on StaffShiftAssignment). */
  manageRosterId: string;
  staffId: string;
  shiftTypeId: string;
  rotationPatternId: string;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
  weeklyOffDayId: string;
  status: string;
  autoAssign: boolean;
};

/** Context card for Assign / Bulk / Edit sheets (from Manage Rosters). */
export type ShiftAssignmentRosterContext = {
  id: string;
  code: string;
  name: string;
  departmentName: string;
  institutionName: string;
  shiftsPerPersonPerDay: number;
};

/** Staff option scoped to a roster group; label includes active standing rules. */
export type ShiftAssignmentStaffOption = RosterFilterOption & {
  code: string;
  staffName: string;
  activeAssignmentCount: number;
};

export type ShiftAssignmentRosterScope = {
  context: ShiftAssignmentRosterContext;
  staff: ShiftAssignmentStaffOption[];
};

export type ShiftAssignmentFormOptions = {
  rosters: RosterFilterOption[];
  shiftTypes: RosterFilterOption[];
};

export type ShiftAssignmentSummary = {
  assignedStaff: number;
  activeStaffTotal: number;
  unassigned: number;
  rotationPatterns: number;
  expiringSoon: number;
};

export type ShiftAssignmentHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export type ShiftAssignmentFilterOptions = {
  institutions: RosterFilterOption[];
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffCategories: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  employeeStatuses: RosterFilterOption[];
};

export type GetShiftAssignmentsParams = {
  page?: string;
  limit?: string;
  staffId?: string;
  shiftTypeId?: string;
  institution?: string;
  department?: string;
  unit?: string;
  designation?: string;
  staffCategory?: string;
  staffGrade?: string;
  employeeStatus?: string;
  status?: string;
  search?: string;
};

/* ---------------------------------
Shift Roster period header
--------------------------------- */

export type ShiftRosterRecord = RosterAuditFields & {
  id: string;
  code: string;
  name: string;
  department: string;
  unit: string;
  roster: string;
  fromDate: string;
  toDate: string;
  status: ShiftRosterPeriodStatus | string;
  publishedAt: string | null;
  publishedBy: string | null;
};

export type ShiftRosterPayload = {
  name?: string | null;
  department?: string | null;
  unit?: string | null;
  roster?: string | null;
  fromDate: Date | string;
  toDate: Date | string;
};

export type GetShiftRostersParams = {
  page?: string;
  limit?: string;
  department?: string;
  unit?: string;
  roster?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
};

/* ---------------------------------
Roster Allocation (the store)
--------------------------------- */

export type RosterAllocationRecord = RosterAuditFields & {
  id: string;
  shiftRosterId: string;
  staffId: string;
  shiftTypeId: string;
  date: string;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  roster: string;
  status: RosterAllocationStatus | string;
  isLeave: boolean;
  hours: number;
  otHours: number;
  dutyLocation: string;
  supervisorId: string | null;
  supervisorName: string;
  attendance: DutyAttendance | string | null;
  comments: string;
  startAt: string | null;
  endAt: string | null;
  day1Hours: number | null;
  day2Hours: number | null;
  totalHours: number | null;
  attendanceAllocation: OvernightAllocationDate | string | null;
  nightHours: number | null;
  nightOt: number | null;
  nightAllowance: number | null;
  mealAllowance: number | null;
  holidayId: string | null;
  payRate: HolidayPayRate | string | null;
  holidayAllowance: number | null;
  grantLieuLeave: boolean;
  sendToPayroll: boolean;
  shiftTypeName?: string;
  holidayName?: string;
};

export type RosterAllocationPayload = {
  shiftRosterId: string;
  staffId: string;
  shiftTypeId: string;
  date: Date | string;
  isLeave?: boolean;
  hours?: number;
  otHours?: number;
  dutyLocation?: string | null;
  supervisorId?: string | null;
  supervisorName?: string | null;
  attendance?: DutyAttendance | string | null;
  comments?: string | null;
  startAt?: Date | string | null;
  endAt?: Date | string | null;
  day1Hours?: number | null;
  day2Hours?: number | null;
  totalHours?: number | null;
  attendanceAllocation?: OvernightAllocationDate | string | null;
  nightHours?: number | null;
  nightOt?: number | null;
  nightAllowance?: number | null;
  mealAllowance?: number | null;
  holidayId?: string | null;
  payRate?: HolidayPayRate | string | null;
  holidayAllowance?: number | null;
  grantLieuLeave?: boolean;
  sendToPayroll?: boolean;
};

export type GetRosterAllocationsParams = {
  page?: string;
  limit?: string;
  shiftRosterId?: string;
  staffId?: string;
  shiftTypeId?: string;
  department?: string;
  unit?: string;
  fromDate?: string;
  toDate?: string;
  date?: string;
  status?: string;
  nightShift?: string;
  overnight?: string;
  holidayId?: string;
  search?: string;
};

/* ---------------------------------
Shift Roster grid (D4 — Load Roster)
--------------------------------- */

export type ShiftCell = {
  allocationId: string;
  shiftTypeId: string;
  code: string;
  label: string;
  timeRange: string;
  isLeave: boolean;
  /**
   * Approved leave application overlaps this duty window (grid amber hint).
   * Independent of `isLeave` (duty leave flag).
   */
  hasApprovedLeave?: boolean;
  /** Gazetted holiday duty (`RosterAllocation.holidayId` set) — distinct PH chip style. */
  holidayId?: string | null;
  hours: number;
  otHours: number;
  status: RosterAllocationStatus | string;
  comments?: string;
  /** Duty-parity fields for Allocate/Edit hydrate (same RosterAllocation store). */
  allocationSource?: 'standing' | 'adhoc' | string;
  staffShiftAssignmentId?: string | null;
  dutyLocationDepartmentId?: string | null;
  /** Organization Unit master (optional duty place). */
  dutyUnitId?: string | null;
  supervisorId?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdUser?: AuthUserSummary | null;
  updatedUser?: AuthUserSummary | null;
  /** Duty place and supervisor names for the read-only details sheet. */
  dutyLocation?: string;
  supervisorName?: string;
  /** Shift Roster may replace or remove this duty here (draft, no PH / night / overnight data). */
  editableHere?: boolean;
  /** Module that owns a duty this grid cannot change. */
  ownerModule?: 'roster_amendments' | 'public_holiday' | 'night' | 'overnight' | null;
};

export type RosterStaffRow = {
  staffId: string;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  designation: string;
  /** Day ISO → zero or more allocated shifts (multi-shift / day allowed). */
  shifts: Record<string, ShiftCell[]>;
  /**
   * Day ISO → staff has approved leave covering that civil day
   * (empty-cell amber hint when no allocation yet).
   */
  approvedLeaveByDay?: Record<string, boolean>;
  /**
   * Day ISO → true when the day sits inside a published period for this staff
   * (Allocate hidden; use Roster Amendments → Extra Duty).
   */
  publishedLockByDay?: Record<string, boolean>;
  /** Day ISO → cell context (weekly off, holiday, roster day limit). */
  dayContext?: Record<string, RosterDayCellContext>;
  /** Active standing assignments overlapping the loaded range. */
  assignments?: RosterRowAssignment[];
  /** The staff member's own Manage Roster code ('' when none). */
  rosterCode?: string;
  hasHomeRoster?: boolean;
  totalHours: number;
  otHours: number;
  status: 'published' | 'draft' | 'amended' | 'none';
};

/** Overlapping duty windows on the same staff × day (Shift Roster summary). */
export type RosterConflictItem = {
  staffId: string;
  staffCode: string;
  staffName: string;
  dateIso: string;
  detail: string;
};

export type RosterGridSummary = {
  staffRostered: number;
  departments: number;
  shiftsThisWeek: number;
  totalHours: number;
  conflicts: number;
  conflictItems: RosterConflictItem[];
};

export type RosterFilterOptions = {
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  rosters: RosterFilterOption[];
  /** Designation master options (INT-R1). */
  designations: RosterFilterOption[];
  /** Staff Grade master options (INT-R2). */
  staffGrades: RosterFilterOption[];
};

export type ShiftTypeChip = {
  id: string;
  code: string;
  name: string;
  timeRange: string;
  durationHours: number;
  /** `works_through` runs on gazetted holidays; `observes` (default) does not. */
  holidayMode?: string | null;
  /** Observes shifts that Public Holiday Shifts may staff on a holiday. */
  holidayEligible?: boolean;
};

/**
 * A duty a standing Shift Assignment plans for a day whose shift type is not on it yet.
 * Nothing is saved until the row is filled; the grid shows it as a ghost chip.
 */
export type PlannedDutyCell = {
  assignmentId: string;
  assignmentCode: string;
  shiftTypeId: string;
  shiftCode: string;
  shiftName: string;
  timeRange: string;
  /** `works_through` shifts keep rostering on gazetted holidays. */
  holidayMode: string | null;
  autoAssign: boolean;
  /** Department of the Manage Roster this assignment belongs to. */
  rosterDepartmentId: string;
  rosterDepartmentName: string;
};

/** Standing assignment facts shown in the row's fill and view sheets. */
export type RosterRowAssignment = {
  id: string;
  code: string;
  shiftName: string;
  shiftCode: string;
  timeRange: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  weeklyOffDay: string;
  autoAssign: boolean;
  rotationPattern: string;
};

/** Per staff × day facts the grid needs to decide what a cell offers. */
export type RosterDayCellContext = {
  /**
   * Duties standing assignments plan here whose shift type is not on the day yet,
   * in start-time order. Empty when none. The day limit does not remove any.
   */
  planned: PlannedDutyCell[];
  /** Standing weekly off day. */
  weeklyOff: boolean;
  /** Gazetted holiday name on this day, if any. */
  holidayName: string | null;
  /** Duties already on this roster day (07:00 → 07:00), all shifts. */
  rosterUsed: number;
  /** Manage Roster shifts-per-person-per-day for this staff member. */
  rosterLimit: number;
};

/** Print / Excel / PDF row cap chosen in the export scope dialog. */
export type ShiftRosterExportScope = '100' | '500' | 'all';

export type LoadRosterParams = {
  department?: string;
  unit?: string;
  roster?: string;
  /** Designation master id (assignment snapshot). */
  designation?: string;
  /** Staff Grade master id (employment). */
  staffGrade?: string;
  fromDate: string;
  toDate: string;
  search?: string;
  page?: string;
  limit?: string;
  /** When set, bypasses the grid page-size cap (100) for export. */
  exportScope?: ShiftRosterExportScope;
};

export type ShiftRosterPeriodAudit = {
  createdByLabel: string;
  createdAt: string | null;
  updatedByLabel: string;
  updatedAt: string | null;
  publishedLabel: string | null;
};

/** Activity-log timeline for Shift Roster Change History (staff × week cells). */
export type ShiftRosterHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export type DeleteShiftRosterStaffAllocationsPayload = {
  staffId: string;
  fromDate: string;
  toDate: string;
};

/** Shift Roster toolbar "Copy from previous period" request (preview and save). */
export type CopyFromPreviousPeriodRequest = {
  department?: string;
  unit?: string;
  roster?: string;
  fromDate: string;
  toDate: string;
  source: 'previous_week' | 'previous_month' | 'same_length' | 'custom';
  /** Custom source window (yyyy-MM-dd). */
  customFrom?: string;
  customTo?: string;
  /** Also copy Shift Roster draft duties from the source window (published only by default). */
  includeDrafts?: boolean;
};

export type CopyFromPreviousPeriodData = {
  /** True for a preview; nothing was written. */
  dryRun: boolean;
  sourceFrom: string;
  sourceTo: string;
  /** Duties found in the source window by status. */
  sourcePublished: number;
  sourceDraft: number;
  /** Draft duties in the window left out because "include drafts" is off. */
  draftAvailable: number;
  /** Copied (save) or would be copied (preview). */
  copied: number;
  skipped: number;
  skippedOccupied: number;
  skippedWeeklyOff: number;
  skippedOutOfRange: number;
  skippedRuleFailed: number;
};

/** Shift Roster toolbar "Clear drafts for this range" request (preview and save). */
export type ClearShiftRosterDraftsRequest = {
  department?: string;
  unit?: string;
  roster?: string;
  fromDate: string;
  toDate: string;
};

export type ClearShiftRosterDraftsData = {
  dryRun: boolean;
  /** Deleted (save) or that would be deleted (preview). */
  deletedCount: number;
  staffCount: number;
  /** Published, amended or other-module duties left untouched. */
  skippedLockedCount: number;
};

export type LoadRosterResult = {
  rows: RosterStaffRow[];
  totalRecords: number;
  summary: RosterGridSummary;
  filterOptions: RosterFilterOptions;
  shiftTypes: ShiftTypeChip[];
  weekLabel: string;
  weekRangeShort: string;
  dayIsos: string[];
  periodAudit: ShiftRosterPeriodAudit | null;
  /** Day ISO → Holiday Calendar name (grid header hint). */
  holidayByDay?: Record<string, string>;
};

export const ROSTER_ALLOCATION_SOURCES = ['standing', 'adhoc', 'extra'] as const;
export type RosterAllocationSource = (typeof ROSTER_ALLOCATION_SOURCES)[number];

/** Live INT-L2 leave hint for duty-writing sheets (not Shift Assignment). */
export type RosterLeavePreview = {
  hasLeave: boolean;
  message: string;
  details: string[];
};

export type GetRosterLeavePreviewInput = {
  staffId: string;
  date: Date | string;
  startTime?: string;
  staffLabel?: string;
};

export type SaveRosterAllocationDraftPayload = {
  allocationId?: string;
  staffId: string;
  shiftTypeId: string;
  rosterDate: Date | string;
  periodFromDate: Date | string;
  periodToDate: Date | string;
  department?: string | null;
  unit?: string | null;
  designation?: string | null;
  roster?: string | null;
  comments?: string | null;
  dutyLocation?: string | null;
  dutyLocationDepartmentId?: string | null;
  /** Organization Unit master id (optional duty place). */
  dutyUnitId?: string | null;
  supervisorId?: string | null;
  attendance?: DutyAttendance | string | null;
  /** standing = StaffShiftAssignment; adhoc = Shift Type master only. */
  allocationSource?: RosterAllocationSource | string | null;
  staffShiftAssignmentId?: string | null;
  /** INT-L2 — Continue after leave soft-warn. */
  acknowledgedWarnings?: boolean;
};

/* ---------------------------------
Duty Roster (D7 — same RosterAllocation store)
--------------------------------- */

export type DutyRosterRow = RosterAuditFields & {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  shiftTypeId: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  dutyLocation: string;
  dutyLocationDepartmentId: string | null;
  dutyUnitId: string | null;
  wardUnit: string;
  department: string;
  roster: string;
  supervisorId: string | null;
  supervisorName: string;
  allocationSource: RosterAllocationSource | string;
  staffShiftAssignmentId: string | null;
  status: RosterAllocationStatus | string;
  /**
   * True when the cell or its Shift Roster period is published/amended.
   * Matches the server write lock (assign / edit / swap / replace / delete).
   */
  writeLocked: boolean;
  attendance: DutyAttendance | string | null;
  comments: string;
  isLeave: boolean;
  /**
   * Approved Leave Application covers this duty's roster day.
   * Independent of `isLeave` (allocation leave flag).
   */
  hasApprovedLeave?: boolean;
  /** Gazetted holiday name for the duty calendar day, when any. */
  holidayName?: string | null;
  date: string;
};

export type DutyRosterSummary = {
  onDutyToday: number;
  present: number;
  lateArrivals: number;
  unfilledDuties: number;
};

/** List = table; Days/Weeks/Months = card browsers with drill-down. */
export const DUTY_ROSTER_VIEW_MODES = [
  'list',
  'days',
  'weeks',
  'months'
] as const;
export type DutyRosterViewMode = (typeof DUTY_ROSTER_VIEW_MODES)[number];

/** Legacy query aliases still accepted by `parseDutyView`. */
export const DUTY_ROSTER_VIEW_ALIASES: Record<string, DutyRosterViewMode> = {
  daily: 'list',
  weekly: 'weeks',
  monthly: 'months'
};

export type DutyRosterFilterOptions = {
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  rosters: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  shifts: RosterFilterOption[];
  staff: RosterFilterOption[];
};

export type DutyRosterShiftOption = RosterFilterOption & {
  startTime: string;
  endTime: string;
  /** Net working hours (times minus break). Used for Total Hours on Shift Roster. */
  durationHours?: number;
};

export type DutyRosterStaffOption = RosterFilterOption & {
  staffCode: string;
  dutyLocation: string;
  wardUnit: string;
  institutionId: string;
  institutionName: string;
  /** Employment working department (staff HR home). */
  workingDepartmentId: string;
  workingDepartmentName: string;
  /**
   * Manage Roster department — preferred default for duty place
   * (assignment roster, else employment roster master).
   */
  rosterDepartmentId: string;
  rosterDepartmentName: string;
  roster: string;
};

export type DutyRosterDepartmentOption = RosterFilterOption & {
  institutionId: string;
};

export type DutyRosterStandingAssignmentOption = RosterFilterOption & {
  shiftTypeId: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  rosterCode: string;
  rosterName: string;
  /** Stored / resolved Manage Roster department id. */
  department: string;
  /** Display name of the Manage Roster department. */
  rosterDepartmentName: string;
  institutionId: string;
  institutionName: string;
  unit: string;
  designation: string;
  rotationPattern: string;
  weeklyOffDay: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: string;
};

export type DutyRosterUnitOption = RosterFilterOption & {
  departmentId: string;
};

export type DutyRosterFormOptions = {
  staff: DutyRosterStaffOption[];
  shiftTypes: DutyRosterShiftOption[];
  supervisors: RosterFilterOption[];
  departments: DutyRosterDepartmentOption[];
  /** Published Organization Units — optional duty place. */
  units: DutyRosterUnitOption[];
};

export type DutyRosterFormValues = {
  /** true = standing assignment mode; false = ad-hoc */
  useStandingAssignment: boolean;
  staffId: string;
  otherStaffId: string;
  staffShiftAssignmentId: string;
  shiftTypeId: string;
  dutyDate: Date | null;
  startTime: string;
  endTime: string;
  useWorkingDepartment: boolean;
  dutyLocationDepartmentId: string;
  dutyUnitId: string;
  supervisorId: string;
  attendance: string;
  comments: string;
};

export type GetDutyRosterParams = {
  page?: string;
  limit?: string;
  department?: string;
  unit?: string;
  roster?: string;
  designation?: string;
  staffGrade?: string;
  shiftTypeId?: string;
  staffId?: string;
  dutyDate?: string;
  view?: DutyRosterViewMode | string;
  search?: string;
};

/** Live assign/edit browse strip — hard blocks + soft leave / weekly-off signals. */
export type DutyConflictPreview = {
  allocations: Array<{
    id: string;
    shiftTypeId: string;
    shiftLabel: string;
    startTime: string;
    endTime: string;
    status: string;
  }>;
  sameShiftTypeExists: boolean;
  dayLimit: number;
  existingCount: number;
  dayLimitReached: boolean;
  blocksSave: boolean;
  blockReason: string | null;
  infoMessage: string | null;
  softWarnMessages: string[];
};

export type DutyRosterHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export type SwapDutyPayload = {
  allocationId?: string;
  staffId: string;
  otherStaffId: string;
  dutyDate: Date | string;
  /** UI-only — confirm dialog copy (stripped by Zod on save). */
  confirmSummary?: string;
  /** INT-L2 — Continue after leave soft-warn. */
  acknowledgedWarnings?: boolean;
};

/** Staff already on duty for a calendar date — Swap partner picker. */
export type DutyRosterSwapCandidate = {
  id: string;
  allocationId: string;
  staffId: string;
  name: string;
  staffCode: string;
  staffName: string;
  shiftTypeId: string;
  shiftName: string;
  startTime: string;
  endTime: string;
  dutyLocation: string;
  wardUnit: string;
  department: string;
  roster: string;
  supervisorName: string;
  status: string;
  allocationSource: string;
  date: string;
};

export type ReplaceDutyPayload = {
  allocationId?: string;
  staffId: string;
  replacementStaffId: string;
  dutyDate: Date | string;
  /** UI-only — confirm dialog copy (stripped before service call). */
  confirmSummary?: string;
  /** INT-L2 — Continue after leave soft-warn. */
  acknowledgedWarnings?: boolean;
};

export type UpdateDutyAttendancePayload = {
  allocationId: string;
  attendance: DutyAttendance | string | null;
};

/* ---------------------------------
Roster Amendment
--------------------------------- */

export type RosterAmendmentRecord = RosterAuditFields & {
  id: string;
  code: string;
  staffId: string;
  dutyDate: string;
  originalShiftTypeId: string;
  amendedShiftTypeId: string | null;
  amendmentType: RosterAmendmentType | string;
  staffCode: string;
  staffName: string;
  department: string;
  originalShiftLabel: string;
  amendedShiftLabel: string;
  swapStaffId: string | null;
  swapStaffName: string;
  dutyLocation: string;
  dutyLocationDepartmentId: string;
  dutyUnitId: string;
  reason: string;
  remarks: string;
  requestedById: string | null;
  requestedByName: string;
  decidedById: string | null;
  decidedAt: string | null;
  status: RosterAmendmentStatus | string;
  /** Approved Leave Application covers the amendment duty date. */
  hasApprovedLeave?: boolean;
  /** Gazetted holiday name for the duty calendar day, when any. */
  holidayName?: string | null;
};

export type RosterAmendmentPayload = {
  staffId: string;
  dutyDate: Date | string;
  originalShiftTypeId: string;
  amendedShiftTypeId?: string | null;
  amendmentType: RosterAmendmentType | string;
  swapStaffId?: string | null;
  /** Snapshot name; server may overwrite from department resolve. */
  dutyLocation?: string | null;
  dutyLocationDepartmentId?: string | null;
  dutyUnitId?: string | null;
  reason?: string | null;
  remarks?: string | null;
  requestedById?: string | null;
  status?: RosterAmendmentStatus | string;
  /** INT-L2 / weekly-off soft warn Continue. */
  acknowledgedWarnings?: boolean;
};

export type GetRosterAmendmentsParams = {
  page?: string;
  limit?: string;
  amendmentNo?: string;
  staffSearch?: string;
  staffId?: string;
  department?: string;
  unit?: string;
  designation?: string;
  staffGrade?: string;
  amendmentType?: string;
  status?: string;
  fromDate?: string;
  toDate?: string;
  requestedById?: string;
  search?: string;
};

export type RosterAmendmentSummary = {
  totalAmendments: number;
  pendingApproval: number;
  approved: number;
  rejected: number;
};

export type RosterAmendmentFilterOptions = {
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  amendmentTypes: RosterFilterOption[];
  statuses: RosterFilterOption[];
  requesters: RosterFilterOption[];
};

export type RosterAmendmentStaffOption = RosterFilterOption & {
  staffCode: string;
  department: string;
  institutionId: string;
  originalShiftTypeId: string;
  originalShiftLabel: string;
};

export type RosterAmendmentReplacementStaffOption = RosterFilterOption & {
  staffCode: string;
  institutionId: string;
  institutionName: string;
  workingDepartmentName: string;
  roster: string;
};

export type RosterAmendmentFormOptions = {
  staff: RosterAmendmentStaffOption[];
  replacementStaff: RosterAmendmentReplacementStaffOption[];
  shiftTypes: RosterFilterOption[];
  amendmentTypes: RosterFilterOption[];
  statuses: RosterFilterOption[];
  requesters: RosterFilterOption[];
  departments: DutyRosterDepartmentOption[];
  /** Published Organization Units — optional duty place. */
  units: DutyRosterUnitOption[];
};

export type RosterAmendmentHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export type RosterAmendmentPublishedDuty = {
  allocationId: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  dutyDate: string;
  originalShiftTypeId: string;
  originalShiftLabel: string;
  startTime: string;
  endTime: string;
  department: string;
  unit: string;
  roster: string;
  dutyLocation: string;
  dutyLocationDepartmentId: string;
  dutyLocationDepartmentName: string;
  dutyUnitId: string;
  dutyUnitName: string;
  supervisorName: string;
  status: RosterAllocationStatus | string;
};

export type RosterAmendmentAllocationLookup = RosterAmendmentPublishedDuty | null;

export type RosterAmendmentDayConflict = {
  id: string;
  shiftTypeId: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  status: string;
};

export type RosterAmendmentConflictPreview = {
  allocations: RosterAmendmentDayConflict[];
  sameShiftTypeExists: boolean;
  dayLimit: number;
  existingCount: number;
  dayLimitReached: boolean;
  blocksSave: boolean;
  blockReason: string | null;
  infoMessage: string | null;
};

export function isRosterAmendmentLocked(
  status: RosterAmendmentStatus | string
): boolean {
  return status === 'approved' || status === 'rejected';
}

export const ROSTER_AMENDMENT_TYPE_OPTIONS: RosterFilterOption[] = [
  { id: 'shift_change', name: 'Shift Change' },
  { id: 'shift_swap', name: 'Shift Swap' },
  { id: 'staff_replacement', name: 'Staff Replacement' },
  { id: 'duty_cancellation', name: 'Duty Cancellation' },
  { id: 'location_change', name: 'Location Change' },
  { id: 'extra_duty', name: 'Extra Duty' }
];

export const ROSTER_AMENDMENT_STATUS_OPTIONS: RosterFilterOption[] = [
  { id: 'draft', name: 'Draft' },
  { id: 'pending_approval', name: 'Pending Approval' },
  { id: 'approved', name: 'Approved' },
  { id: 'rejected', name: 'Rejected' }
];

/* ---------------------------------
Night Shifts (D9 — derived from RosterAllocation)
--------------------------------- */

export const CONSECUTIVE_NIGHT_LIMIT = 3;

export type NightShiftRecord = RosterAuditFields & {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  /** Duty place FK — edit on Duty Roster. */
  dutyLocationDepartmentId: string | null;
  dutyDepartmentName: string;
  dutyUnitId: string | null;
  dutyUnitName: string;
  shiftDate: string;
  shiftTypeId: string;
  nightShift: string;
  startTime: string;
  endTime: string;
  nightHours: number;
  nightOt: number;
  nightAllowance: number;
  mealAllowance: number;
  consecutiveNights: number;
  payrollReady: boolean;
  status: RosterAllocationStatus | string;
  remarks: string;
  /** Approved Leave Application covers this night duty's roster day. */
  hasApprovedLeave?: boolean;
  /** Gazetted holiday name for the shift calendar day, when any. */
  holidayName?: string | null;
};

export type NightShiftSummary = {
  nightShiftsThisCycle: number;
  cycleLabel: string;
  staffOnNightDuty: number;
  staffUnitsLabel: string;
  nightAllowancePayable: string;
  consecutiveNightAlerts: number;
};

export type GetNightShiftsParams = {
  page?: string;
  limit?: string;
  fromDate?: string;
  toDate?: string;
  department?: string;
  unit?: string;
  designation?: string;
  staffGrade?: string;
  shiftTypeId?: string;
  staffSearch?: string;
  status?: string;
  search?: string;
};

export type NightShiftPayload = {
  staffId: string;
  shiftTypeId: string;
  shiftDate: Date | string;
  nightHours?: number | null;
  nightOt?: number | null;
  nightAllowance?: number | null;
  mealAllowance?: number | null;
  sendToPayroll?: boolean;
  remarks?: string | null;
  /** INT-L2 / weekly-off — Continue after soft-warn. */
  acknowledgedWarnings?: boolean;
};

export type NightShiftFilterOptions = {
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  shiftTypes: RosterFilterOption[];
  statuses: RosterFilterOption[];
};

export type NightShiftTypeFormOption = RosterFilterOption & {
  startTime: string;
  endTime: string;
  nightHours: string;
  nightAllowance: string;
  mealAllowance: string;
};

export type NightShiftStaffOption = RosterFilterOption & {
  staffCode: string;
  institutionId: string;
  institutionName: string;
  workingDepartmentName: string;
  /** Manage Roster department — preferred duty place default. */
  rosterDepartmentName: string;
  /** Roster dept, else working dept — shown as default duty place on Add. */
  preferredDutyDepartmentName: string;
  unit: string;
  roster: string;
};

export type NightShiftFormOptions = {
  staff: NightShiftStaffOption[];
  shiftTypes: NightShiftTypeFormOption[];
};

/** Proactive conflict strip for Add/Edit night shift sheet. */
export type NightShiftDayConflict = {
  id: string;
  shiftTypeId: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  status: string;
  isNightShift: boolean;
};

export type NightShiftConflictPreview = {
  allocations: NightShiftDayConflict[];
  sameShiftTypeExists: boolean;
  dayLimit: number;
  existingCount: number;
  dayLimitReached: boolean;
  consecutiveNightsPreview: number;
  exceedsConsecutivePolicy: boolean;
  blocksSave: boolean;
  blockReason: string | null;
  infoMessage: string | null;
};

export type NightShiftHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export const NIGHT_SHIFT_STATUS_OPTIONS: RosterFilterOption[] = [
  { id: 'draft', name: 'Draft' },
  { id: 'pending_approval', name: 'Pending Approval' },
  { id: 'published', name: 'Published' },
  { id: 'amended', name: 'Amended' }
];

export function exceedsConsecutiveNightPolicy(nights: number): boolean {
  return nights > CONSECUTIVE_NIGHT_LIMIT;
}

/* ---------------------------------
Overnight Shifts (derived register)
--------------------------------- */

export type OvernightShiftRecord = RosterAuditFields & {
  id: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  /** Duty place FK — edit on Duty Roster. */
  dutyLocationDepartmentId: string | null;
  dutyDepartmentName: string;
  dutyUnitId: string | null;
  dutyUnitName: string;
  shiftTypeId: string;
  overnightShift: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  day1Hours: number;
  day2Hours: number;
  totalHours: number;
  attendanceAllocation: OvernightAllocationDate;
  attendanceDate: string;
  overnightOt: number;
  overnightAllowance: number;
  payrollReady: boolean;
  autoSplit: boolean;
  status: RosterAllocationStatus | string;
  remarks: string;
  /** Approved Leave Application covers this overnight duty's start roster day. */
  hasApprovedLeave?: boolean;
  /** Gazetted holiday name for the start calendar day, when any. */
  holidayName?: string | null;
};

export type OvernightShiftSummary = {
  overnightShifts: number;
  cycleLabel: string;
  crossMidnightHours: number;
  overnightOtHours: number;
  allocationConflicts: number;
};

export type GetOvernightShiftsParams = {
  page?: string;
  limit?: string;
  fromDate?: string;
  toDate?: string;
  department?: string;
  unit?: string;
  designation?: string;
  staffGrade?: string;
  shiftTypeId?: string;
  allocationDate?: string;
  staffSearch?: string;
  status?: string;
  search?: string;
};

export type OvernightShiftPayload = {
  staffId: string;
  shiftTypeId: string;
  startDate: Date | string;
  endDate: Date | string;
  /** Ignored on save — server uses ShiftType.startTime / endTime. */
  startTime?: string | null;
  endTime?: string | null;
  day1Hours?: number | null;
  day2Hours?: number | null;
  totalHours?: number | null;
  attendanceAllocation?: OvernightAllocationDate;
  overnightOt?: number | null;
  overnightAllowance?: number | null;
  autoSplit?: boolean;
  sendToPayroll?: boolean;
  remarks?: string | null;
  /** INT-L2 / weekly-off — Continue after soft-warn. */
  acknowledgedWarnings?: boolean;
};

/** Proactive conflict strip for Add/Edit overnight shift sheet. */
export type OvernightShiftDayConflict = {
  id: string;
  shiftTypeId: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  status: string;
  isOvernight: boolean;
};

export type OvernightShiftConflictPreview = {
  allocations: OvernightShiftDayConflict[];
  sameShiftTypeExists: boolean;
  dayLimit: number;
  existingCount: number;
  dayLimitReached: boolean;
  blocksSave: boolean;
  blockReason: string | null;
  infoMessage: string | null;
};

export type OvernightShiftFilterOptions = {
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  shiftTypes: RosterFilterOption[];
  allocationOptions: RosterFilterOption[];
  statuses: RosterFilterOption[];
};

export type OvernightShiftTypeFormOption = RosterFilterOption & {
  startTime: string;
  endTime: string;
  allowance: string;
};

export type OvernightShiftStaffOption = RosterFilterOption & {
  staffCode: string;
  institutionId: string;
  institutionName: string;
  workingDepartmentName: string;
  /** Manage Roster department — preferred duty place default. */
  rosterDepartmentName: string;
  /** Roster dept, else working dept — shown as default duty place on Add. */
  preferredDutyDepartmentName: string;
  unit: string;
  roster: string;
};

export type OvernightShiftFormOptions = {
  staff: OvernightShiftStaffOption[];
  shiftTypes: OvernightShiftTypeFormOption[];
};

export type OvernightShiftHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

export const OVERNIGHT_SHIFT_STATUS_OPTIONS: RosterFilterOption[] = [
  { id: 'draft', name: 'Draft' },
  { id: 'pending_approval', name: 'Pending Approval' },
  { id: 'published', name: 'Published' },
  { id: 'amended', name: 'Amended' }
];

export const OVERNIGHT_ALLOCATION_OPTIONS: RosterFilterOption[] = [
  { id: 'shift_start', name: 'Shift Start Date' },
  { id: 'shift_end', name: 'Shift End Date' },
  { id: 'split_both', name: 'Split Across Both Days' }
];

/* ---------------------------------
Holiday Calendar (v1 stub)
--------------------------------- */

export type HolidayCalendarRecord = RosterAuditFields & {
  id: string;
  code: string;
  name: string;
  typeId: HolidayTypeId | string;
  date: string;
};

export type HolidayCalendarPayload = {
  name: string;
  typeId: HolidayTypeId | string;
  date: Date | string;
};

export type GetHolidayCalendarParams = {
  page?: string;
  limit?: string;
  typeId?: string;
  fromDate?: string;
  toDate?: string;
  search?: string;
};

/* ---------------------------------
Public Holiday Shifts
--------------------------------- */

/** User-selectable on PH Add/Edit. Published / Amended are system-managed. */
export const PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUSES = [
  'pending_approval',
  'approved',
  'rejected'
] as const;

export type PublicHolidayShiftEditableStatus =
  (typeof PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUSES)[number];

export const PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUS_OPTIONS: RosterFilterOption[] =
  [
    { id: 'pending_approval', name: 'Pending Approval' },
    { id: 'approved', name: 'Approved' },
    { id: 'rejected', name: 'Rejected' }
  ];

/** Filters + register labels (includes system statuses; no Draft). */
export const PUBLIC_HOLIDAY_SHIFT_STATUSES = [
  ...PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUSES,
  'published',
  'amended'
] as const;

export const PUBLIC_HOLIDAY_SHIFT_STATUS_OPTIONS: RosterFilterOption[] = [
  ...PUBLIC_HOLIDAY_SHIFT_EDITABLE_STATUS_OPTIONS,
  { id: 'published', name: 'Published' },
  { id: 'amended', name: 'Amended' }
];

export type PublicHolidayShiftStatus =
  | (typeof PUBLIC_HOLIDAY_SHIFT_STATUSES)[number]
  /** @deprecated legacy rows only — treat as pending_approval */
  | 'draft';

export type PublicHolidayShiftRecord = RosterAuditFields & {
  id: string;
  holidayId: string;
  holidayName: string;
  holidayTypeId: string;
  holidayType: string;
  dutyDate: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  department: string;
  unit: string;
  shiftTypeId: string;
  shiftLabel: string;
  workedHours: number;
  payRate: string;
  holidayAllowance: number;
  dutyLocation: string;
  dutyLocationDepartmentId: string;
  dutyUnitId: string;
  lieuLeave: boolean;
  sendToPayroll: boolean;
  status: PublicHolidayShiftStatus;
  remarks: string;
  /** Approved Leave Application covers this holiday duty's roster day. */
  hasApprovedLeave?: boolean;
};

export type PublicHolidayShiftSummary = {
  holidayDuties: number;
  cycleLabel: string;
  staffOnHolidayDuty: number;
  holidayPayPayableLabel: string;
  lieuDaysGranted: number;
};

export type GetPublicHolidayShiftsParams = {
  page?: string;
  limit?: string;
  holidayId?: string;
  holidayTypeId?: string;
  fromDate?: string;
  toDate?: string;
  department?: string;
  unit?: string;
  designation?: string;
  staffGrade?: string;
  payRate?: string;
  status?: string;
  search?: string;
};

export type PublicHolidayShiftPayload = {
  holidayId: string;
  staffId: string;
  shiftTypeId: string;
  /** Optional; server always derives duty date from HolidayCalendar. */
  dutyDate?: Date | string | null;
  workedHours?: number | null;
  payRate: string;
  holidayAllowance?: number | null;
  /** Department ObjectId — server snapshots name into dutyLocation. */
  dutyLocationDepartmentId?: string | null;
  /** Organization Unit master id (optional duty place). */
  dutyUnitId?: string | null;
  grantLieuLeave: boolean;
  sendToPayroll: boolean;
  status: string;
  remarks?: string | null;
  /** INT-L2 — Continue after leave soft-warn. */
  acknowledgedWarnings?: boolean;
};

/** Bulk Assign Holiday Duty — one shared form applied per selected staff. */
export type PublicHolidayBulkShiftPayload = Omit<
  PublicHolidayShiftPayload,
  'staffId'
> & {
  staffIds: string[];
  /**
   * When true (default), each staff keeps their working department
   * (`dutyLocationDepartmentId` ignored). When false, shared place FKs apply.
   */
  useWorkingDepartment?: boolean;
};

export type PublicHolidayBulkCreateResult = {
  count: number;
  ids: string[];
  skipped: Array<{ staffId: string; reason: string }>;
};

export type PublicHolidayShiftFilterOptions = {
  holidays: RosterFilterOption[];
  holidayTypes: RosterFilterOption[];
  departments: RosterFilterOption[];
  units: RosterFilterOption[];
  designations: RosterFilterOption[];
  staffGrades: RosterFilterOption[];
  payRates: RosterFilterOption[];
  statuses: RosterFilterOption[];
};

export type PublicHolidayShiftFormOptions = {
  holidays: (RosterFilterOption & { typeId: string; date: string })[];
  holidayTypes: RosterFilterOption[];
  shifts: (RosterFilterOption & { workedHours: string })[];
  staff: (RosterFilterOption & {
    staffCode: string;
    departmentId: string;
    department: string;
    unit: string;
    institutionId: string;
    institutionName: string;
  })[];
  /** Published departments; filter client-side by staff institutionId. */
  departments: (RosterFilterOption & { institutionId: string })[];
  /** Published Organization Units — optional duty place. */
  units: DutyRosterUnitOption[];
  payRates: RosterFilterOption[];
  statuses: RosterFilterOption[];
};

/** Proactive conflict strip for Add/Edit holiday shift sheet. */
export type PublicHolidayShiftDayConflict = {
  id: string;
  shiftTypeId: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  status: string;
};

export type PublicHolidayShiftConflictPreview = {
  allocations: PublicHolidayShiftDayConflict[];
  sameShiftTypeExists: boolean;
  dayLimit: number;
  existingCount: number;
  dayLimitReached: boolean;
  blocksSave: boolean;
  blockReason: string | null;
  infoMessage: string | null;
};

export type PublicHolidayShiftHistoryEntry = {
  id: string;
  title: string;
  detail: string;
  userLabel: string;
  at: string;
};

/** An active Fixed shift assignment the header "Allocate Shift" sheet can write from. */
export type AllocatableAssignment = {
  id: string;
  code: string;
  staffId: string;
  staffCode: string;
  staffName: string;
  shiftTypeId: string;
  shiftName: string;
  timeRange: string;
  department: string;
  unit: string;
  rosterCode: string;
  /** Department of the assignment's Manage Roster (the duty department is locked to it). */
  rosterDepartmentId: string;
  rosterDepartmentName: string;
  /** yyyy-MM-dd */
  effectiveFrom: string;
  /** yyyy-MM-dd, null = open ended */
  effectiveTo: string | null;
  weeklyOffDay: string;
  autoAssign: boolean;
};

export type AllocateRangeMode = 'standing' | 'adhoc';

export type AllocateRangeRequest = {
  mode: AllocateRangeMode;
  staffId: string;
  /** Standing mode: the shift assignment to allocate from. */
  assignmentId?: string | null;
  /** Ad-hoc mode: the shift type to allocate. */
  shiftTypeId?: string | null;
  /** yyyy-MM-dd, inside the loaded roster period. */
  fromDate: string;
  toDate: string;
  /** The loaded roster period (the same one the grid shows). */
  periodFromDate: string;
  periodToDate: string;
  dutyLocationDepartmentId?: string | null;
  dutyUnitId?: string | null;
  supervisorId?: string | null;
  /** Days to write (yyyy-MM-dd). Used by the save only. */
  dates?: string[];
};

export type AllocateRangeDayStatus =
  | 'create'
  | 'create_on_leave'
  | 'outside_window'
  | 'published'
  | 'occupied'
  | 'holiday'
  | 'on_leave'
  | 'weekly_off'
  | 'covered_by_standing';

export type AllocateRangeDayPreview = {
  dateIso: string;
  status: AllocateRangeDayStatus;
  selectable: boolean;
  defaultSelected: boolean;
  reason: string;
};

export type AllocateRangePreview = {
  staffLabel: string;
  shiftLabel: string;
  days: AllocateRangeDayPreview[];
};

export type AllocateRangeResult = {
  created: number;
  flaggedOnLeave: number;
  failed: number;
  /** First few reasons a day could not be saved (ad-hoc saves only). */
  failures: Array<{ dateIso: string; message: string }>;
};
