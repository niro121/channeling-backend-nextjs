/**
 * Non-admin Staff Attendance permission smoke.
 *
 * 1. Scans attendance server actions so critical mutations require edit/add/delete
 *    (not only view).
 * 2. Prints a manual QA checklist for view-only vs editor User Groups.
 *
 * Usage (from apps/hrm):
 *   npm run smoke:attendance-permissions
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(__dirname, '..');
const actionsDir = resolve(appRoot, 'app/actions/attendance-actions');

/** Mirrors lib/attendance-permission-matrix.ts (keep in sync). */
const MUTATIONS = [
  {
    file: 'attendance-confirm-roster.actions.ts',
    symbol: 'confirmAttendanceDayToRosterAction',
    required: 'edit'
  },
  {
    file: 'attendance-confirm-roster.actions.ts',
    symbol: 'confirmAttendanceDateToRosterAction',
    required: 'edit'
  },
  {
    file: 'attendance-correction.actions.ts',
    symbol: 'createAttendanceCorrectionAction',
    required: 'add'
  },
  {
    file: 'attendance-correction.actions.ts',
    symbol: 'approveAttendanceCorrectionsAction',
    required: 'edit'
  },
  {
    file: 'attendance-correction.actions.ts',
    symbol: 'rejectAttendanceCorrectionsAction',
    required: 'edit'
  },
  {
    file: 'fingerprint-verification.actions.ts',
    symbol: 'saveFingerprintVerificationAction',
    required: 'edit'
  },
  {
    file: 'attendance-day.actions.ts',
    symbol: 'recomputeAttendanceDaysForDateAction',
    required: 'edit'
  },
  {
    file: 'device.actions.ts',
    symbol: 'createAttendanceDeviceAction',
    required: 'add'
  },
  {
    file: 'device.actions.ts',
    symbol: 'updateAttendanceDeviceAction',
    required: 'edit'
  }
];

const VIEWS = [
  {
    file: 'rfid-attendance.actions.ts',
    symbol: 'getRfidAttendanceDashboardAction',
    required: 'view'
  },
  {
    file: 'rfid-attendance.actions.ts',
    symbol: 'getRfidAttendanceExceptionsAction',
    required: 'view'
  },
  {
    file: 'daily-attendance.actions.ts',
    symbol: 'getDailyAttendanceRegisterAction',
    required: 'view'
  },
  {
    file: 'attendance-correction.actions.ts',
    symbol: 'getAttendanceCorrectionsAction',
    required: 'view'
  }
];

function extractFunctionBody(source, symbol) {
  const start = source.indexOf(`export async function ${symbol}`);
  if (start < 0) return null;
  const nextExport = source.indexOf('\nexport async function ', start + 1);
  const end = nextExport >= 0 ? nextExport : source.length;
  return source.slice(start, end);
}

function assertRequirePermission(body, required) {
  const re = new RegExp(
    `requirePermission\\(\\s*['"]attendance['"]\\s*,\\s*['"]${required}['"]\\s*\\)`
  );
  return re.test(body);
}

function checkCapability(cap) {
  const path = resolve(actionsDir, cap.file);
  if (!existsSync(path)) {
    return { ok: false, message: `Missing file ${cap.file}` };
  }
  const source = readFileSync(path, 'utf8');
  const body = extractFunctionBody(source, cap.symbol);
  if (!body) {
    return { ok: false, message: `Missing export ${cap.symbol} in ${cap.file}` };
  }
  if (!assertRequirePermission(body, cap.required)) {
    return {
      ok: false,
      message: `${cap.symbol} must call requirePermission('attendance', '${cap.required}')`
    };
  }
  return { ok: true, message: `${cap.symbol} → ${cap.required}` };
}

let failed = 0;

console.log('Staff Attendance — permission smoke (action gates)\n');

console.log('Mutations (must not be view-only):');
for (const cap of MUTATIONS) {
  const result = checkCapability(cap);
  const mark = result.ok ? 'PASS' : 'FAIL';
  console.log(`  [${mark}] ${result.message}`);
  if (!result.ok) failed += 1;
}

console.log('\nViews (view-only must keep):');
for (const cap of VIEWS) {
  const result = checkCapability(cap);
  const mark = result.ok ? 'PASS' : 'FAIL';
  console.log(`  [${mark}] ${result.message}`);
  if (!result.ok) failed += 1;
}

console.log(`
Manual QA (non-admin User Groups) — after re-login:

  A. View-only group: attendance → view only
     [ ] Open /rfid-attendance, /attendance-daily, /attendance-corrections (pages load)
     [ ] Exceptions card opens queue (read-only)
     [ ] Confirm to Duty Roster controls hidden / denied
     [ ] Add / Approve / Reject correction controls hidden / denied
     [ ] Fingerprint Save hidden / denied
     [ ] Device Add / Edit hidden / denied

  B. Editor group: attendance → view + add + edit (+ delete optional)
     [ ] Confirm single day + bulk date on Daily Attendance succeeds
     [ ] Create + approve (or reject) a correction succeeds
     [ ] Fingerprint Save succeeds
     [ ] Device create/update succeeds

  C. Admin bypass still works (optional sanity)

Also run: npm run test -- tests/lib/attendance-permission-matrix.test.ts
`);

if (failed > 0) {
  console.error(`Permission smoke FAILED (${failed} check(s)).`);
  process.exit(1);
}

console.log('Permission smoke OK (action gates). Complete manual QA with two non-admin users.');
process.exit(0);
