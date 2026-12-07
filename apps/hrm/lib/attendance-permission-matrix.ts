/**
 * Staff Attendance permission matrix (resource: `attendance`).
 *
 * Acceptance: view-only users can browse; they cannot correct or confirm.
 * Mutating server actions must call requirePermission with the levels below.
 */

export type AttendancePermissionAction = 'view' | 'add' | 'edit' | 'delete';

export type AttendanceCapability = {
  id: string;
  label: string;
  /** Server action file under app/actions/attendance-actions/ */
  actionFile: string;
  /** Function name (or unique substring) that must call requirePermission */
  actionSymbol: string;
  required: AttendancePermissionAction;
  /** Shown in UI when user has this grant (may be stricter than action). */
  uiGrant?: AttendancePermissionAction;
};

/** Critical mutating capabilities for non-admin smoke (acceptance #6). */
export const ATTENDANCE_MUTATION_CAPABILITIES: AttendanceCapability[] = [
  {
    id: 'confirm-day',
    label: 'Confirm day to Duty Roster',
    actionFile: 'attendance-confirm-roster.actions.ts',
    actionSymbol: 'confirmAttendanceDayToRosterAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'confirm-date',
    label: 'Confirm date to Duty Roster (bulk)',
    actionFile: 'attendance-confirm-roster.actions.ts',
    actionSymbol: 'confirmAttendanceDateToRosterAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'correction-create',
    label: 'Create attendance correction',
    actionFile: 'attendance-correction.actions.ts',
    actionSymbol: 'createAttendanceCorrectionAction',
    required: 'add',
    uiGrant: 'edit'
  },
  {
    id: 'correction-approve',
    label: 'Approve attendance corrections',
    actionFile: 'attendance-correction.actions.ts',
    actionSymbol: 'approveAttendanceCorrectionsAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'correction-reject',
    label: 'Reject attendance corrections',
    actionFile: 'attendance-correction.actions.ts',
    actionSymbol: 'rejectAttendanceCorrectionsAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'fingerprint-save',
    label: 'Save fingerprint verification',
    actionFile: 'fingerprint-verification.actions.ts',
    actionSymbol: 'saveFingerprintVerificationAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'recompute-day',
    label: 'Recompute attendance days for date',
    actionFile: 'attendance-day.actions.ts',
    actionSymbol: 'recomputeAttendanceDaysForDateAction',
    required: 'edit',
    uiGrant: 'edit'
  },
  {
    id: 'device-create',
    label: 'Create attendance device',
    actionFile: 'device.actions.ts',
    actionSymbol: 'createAttendanceDeviceAction',
    required: 'add',
    uiGrant: 'edit'
  },
  {
    id: 'device-update',
    label: 'Update attendance device',
    actionFile: 'device.actions.ts',
    actionSymbol: 'updateAttendanceDeviceAction',
    required: 'edit',
    uiGrant: 'edit'
  }
];

/** Read-only capabilities view-only users must keep. */
export const ATTENDANCE_VIEW_CAPABILITIES: AttendanceCapability[] = [
  {
    id: 'rfid-dashboard',
    label: 'RFID Attendance dashboard',
    actionFile: 'rfid-attendance.actions.ts',
    actionSymbol: 'getRfidAttendanceDashboardAction',
    required: 'view'
  },
  {
    id: 'rfid-exceptions',
    label: 'RFID Exceptions queue',
    actionFile: 'rfid-attendance.actions.ts',
    actionSymbol: 'getRfidAttendanceExceptionsAction',
    required: 'view'
  },
  {
    id: 'daily-list',
    label: 'Daily Attendance list',
    actionFile: 'daily-attendance.actions.ts',
    actionSymbol: 'getDailyAttendanceRegisterAction',
    required: 'view'
  },
  {
    id: 'corrections-list',
    label: 'Corrections list',
    actionFile: 'attendance-correction.actions.ts',
    actionSymbol: 'getAttendanceCorrectionsAction',
    required: 'view'
  }
];

export type AttendanceGrantSet = Record<AttendancePermissionAction, boolean>;

export const ATTENDANCE_VIEW_ONLY_GRANTS: AttendanceGrantSet = {
  view: true,
  add: false,
  edit: false,
  delete: false
};

/** Editor persona used for smoke (includes add for create correction/device). */
export const ATTENDANCE_EDITOR_GRANTS: AttendanceGrantSet = {
  view: true,
  add: true,
  edit: true,
  delete: true
};

export function attendanceGrantsAllow(
  grants: AttendanceGrantSet,
  required: AttendancePermissionAction
): boolean {
  return grants[required] === true;
}

/** Manual QA routes for view-only vs editor smoke. */
export const ATTENDANCE_PERMISSION_SMOKE_ROUTES = [
  '/attendance',
  '/rfid-attendance',
  '/attendance-daily',
  '/fingerprint-verification',
  '/attendance-devices',
  '/attendance-corrections',
  '/attendance-summary',
  '/attendance-logs'
] as const;
